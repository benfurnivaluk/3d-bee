"""Web wizard: upload a .docx, review the report, fix issues one by one or all at once, export."""
from __future__ import annotations

import os
import threading
import uuid

from flask import (Flask, Response, abort, flash, redirect, render_template, request, send_file,
                   url_for)

from . import checks, export_html, export_md, export_pdf, fixes, pipeline, report
from .charts import ensure_rendered

MAX_HISTORY = 30


class Store:
    """In-memory workspace store (one per uploaded document)."""

    def __init__(self):
        self.items = {}
        self.lock = threading.Lock()

    def new(self, name, data):
        sid = uuid.uuid4().hex
        with self.lock:
            self.items[sid] = {"name": name, "docx": data, "history": [], "log": [], "skipped": set()}
        return sid

    def get(self, sid):
        item = self.items.get(sid)
        if item is None:
            abort(404)
        return item


def create_app():
    app = Flask(__name__)
    app.secret_key = os.environ.get("DOCX_A11Y_SECRET") or os.urandom(24)
    app.config["MAX_CONTENT_LENGTH"] = 100 * 1024 * 1024
    store = Store()

    def load(sid):
        item = store.get(sid)
        model = pipeline.model_from_bytes(item["docx"], item["name"])
        return item, model

    def commit(item, model, message):
        item["history"].append((item["docx"], list(item["log"])))
        item["history"] = item["history"][-MAX_HISTORY:]
        item["docx"] = pipeline.save_bytes(model)
        item["log"].append(message)

    def stem(item):
        return os.path.splitext(item["name"])[0] or "document"

    @app.context_processor
    def helpers():
        return {"SEV_LABEL": report.SEV_LABEL, "MODE_LABEL": report.MODE_LABEL, "checks": checks}

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.post("/upload")
    def upload():
        f = request.files.get("document")
        if not f or not f.filename:
            flash("Choose a Word document (.docx) to upload.", "error")
            return redirect(url_for("index"))
        if not f.filename.lower().endswith((".docx", ".docm", ".dotx")):
            flash("The file must be a Word document saved as .docx. Open .doc files in Word and save as .docx first.", "error")
            return redirect(url_for("index"))
        data = f.read()
        try:
            pipeline.model_from_bytes(data, f.filename)
        except Exception as e:  # noqa: BLE001
            flash(f"That file could not be read as a Word document ({e.__class__.__name__}).", "error")
            return redirect(url_for("index"))
        sid = store.new(os.path.basename(f.filename), data)
        return redirect(url_for("dashboard", sid=sid))

    @app.get("/d/<sid>")
    def dashboard(sid):
        item, model = load(sid)
        issues = checks.audit(model)
        s = checks.summary(issues)
        return render_template("dashboard.html", sid=sid, item=item, model=model, issues=issues, s=s,
                               score=report.score(issues), inv=report.inventory(model),
                               fixable=[i for i in issues if i.fix and i.fix.mode != checks.MANUAL])

    @app.post("/d/<sid>/fix/<issue_id>")
    def fix_one(sid, issue_id):
        item, model = load(sid)
        issue = next((i for i in checks.audit(model) if i.id == issue_id), None)
        back = request.form.get("next") or "dashboard"
        if issue is None:
            flash("That issue has already been fixed.", "info")
        else:
            value = request.form.get("value")
            if value is not None:
                value = value.strip()
            try:
                msg = fixes.apply_fix(model, issue, value if value != "" else
                                      (None if issue.fix.mode in (checks.AUTO, checks.SUGGESTED) else ""))
                commit(item, model, msg)
                flash(msg, "success")
            except fixes.FixError as e:
                flash(str(e), "error")
                if back == "wizard":
                    return redirect(url_for("wizard", sid=sid, issue=issue_id))
        if back == "wizard":
            return redirect(url_for("wizard", sid=sid))
        return redirect(url_for("dashboard", sid=sid) + "#issues")

    @app.post("/d/<sid>/skip/<issue_id>")
    def skip(sid, issue_id):
        store.get(sid)["skipped"].add(issue_id)
        return redirect(url_for("wizard", sid=sid))

    @app.post("/d/<sid>/fix-all")
    def fix_all(sid):
        item = store.get(sid)
        accept = request.form.get("accept_suggestions") == "yes"
        model, log = fixes.fix_all(lambda: pipeline.model_from_bytes(item["docx"], item["name"]),
                                   accept_suggestions=accept)
        if log:
            item["history"].append((item["docx"], list(item["log"])))
            item["docx"] = pipeline.save_bytes(model)
            item["log"].extend(log)
            flash(f"Applied {len(log)} fixes. Issues that need your input are listed below.", "success")
        else:
            flash("There were no automatic fixes left to apply.", "info")
        return redirect(url_for("dashboard", sid=sid))

    @app.post("/d/<sid>/undo")
    def undo(sid):
        item = store.get(sid)
        if item["history"]:
            item["docx"], item["log"] = item["history"].pop()
            flash("Last change undone.", "success")
        return redirect(request.form.get("back") or url_for("dashboard", sid=sid))

    @app.get("/d/<sid>/wizard")
    def wizard(sid):
        item, model = load(sid)
        issues = [i for i in checks.audit(model) if i.fix and i.fix.mode != checks.MANUAL]
        pending = [i for i in issues if i.id not in item["skipped"]]
        wanted = request.args.get("issue")
        current = next((i for i in pending if i.id == wanted), None) or (pending[0] if pending else None)
        img = None
        if current is not None and current.image_id:
            img = next((m for m in model.images if m.id == current.image_id), None)
        return render_template("wizard.html", sid=sid, item=item, issue=current, img=img,
                               remaining=len(pending), total=len(issues), skipped=len(item["skipped"]))

    @app.post("/d/<sid>/wizard/restart")
    def wizard_restart(sid):
        store.get(sid)["skipped"].clear()
        return redirect(url_for("wizard", sid=sid))

    @app.get("/d/<sid>/alt-text")
    def alt_text(sid):
        item, model = load(sid)
        issues = {i.image_id: i for i in checks.audit(model) if i.image_id and i.fix and i.fix.action == "set_alt"}
        return render_template("alt_text.html", sid=sid, item=item, images=model.images, issues=issues)

    @app.post("/d/<sid>/alt-text")
    def alt_text_save(sid):
        item, model = load(sid)
        changed, errors = 0, []
        for img in model.images:
            new = (request.form.get(f"alt-{img.id}") or "").strip()
            if not new or new == img.alt:
                continue
            fake = checks.Issue("ALT", checks.ERROR, "", "", "", "", target=img,
                                fix=checks.Fix("set_alt", checks.INPUT, ""))
            try:
                fixes.apply_fix(model, fake, new)
                changed += 1
            except fixes.FixError as e:
                errors.append(f"{img.id}: {e}")
        if changed:
            commit(item, model, f"Alt text updated for {changed} image(s)")
            flash(f"Saved alt text for {changed} image(s).", "success")
        for e in errors:
            flash(e, "error")
        return redirect(url_for("alt_text", sid=sid) if errors else url_for("dashboard", sid=sid))

    @app.get("/d/<sid>/img/<image_id>")
    def image(sid, image_id):
        _, model = load(sid)
        img = next((m for m in model.images if m.id == image_id), None)
        if img is None:
            abort(404)
        data = ensure_rendered(img) if img.kind == "chart" else img.data
        if not data:
            abort(404)
        return Response(data, mimetype=img.mime)

    @app.get("/d/<sid>/preview")
    def preview(sid):
        _, model = load(sid)
        return Response(export_html.render(model, preview=True), mimetype="text/html")

    @app.get("/d/<sid>/download/<kind>")
    def download(sid, kind):
        item, model = load(sid)
        name = stem(item)
        import io

        def send(data, filename, mimetype):
            return send_file(io.BytesIO(data), mimetype=mimetype, as_attachment=True, download_name=filename)

        if kind == "docx":
            return send(item["docx"], f"{name}-accessible.docx",
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        issues = checks.audit(model)
        if kind == "report-html":
            return send(report.to_html(model, issues, item["log"]).encode(), f"{name}-accessibility-report.html", "text/html")
        if kind == "report-json":
            return send(report.to_json(model, issues, item["log"]).encode(), f"{name}-accessibility-report.json", "application/json")
        if kind == "report-md":
            return send(report.to_markdown(model, issues, item["log"]).encode(), f"{name}-accessibility-report.md", "text/markdown")
        try:
            pipeline.ensure_exportable(model)
        except pipeline.ExportBlocked as e:
            flash(str(e) + ". Use the alt text page to add it.", "error")
            return redirect(url_for("dashboard", sid=sid) + "#export")
        if kind == "pdf":
            return send(export_pdf.to_pdf(model), f"{name}-accessible.pdf", "application/pdf")
        if kind == "govuk":
            return send(export_md.build_package(model, export_md.GOVUK)[0], f"{name}-govuk-markdown.zip", "application/zip")
        if kind == "scotgov":
            return send(export_md.build_package(model, export_md.SCOTGOV)[0], f"{name}-govscot-markdown.zip", "application/zip")
        if kind == "all":
            files, pdf_checks = pipeline.export_all(model, ("pdf", "govuk", "scotgov", "html", "report"))
            files[f"{name}-accessible.docx"] = item["docx"]
            files[f"{name}-accessibility-report.html"] = report.to_html(model, issues, item["log"], pdf_checks).encode()
            return send(pipeline.bundle(files), f"{name}-accessible-exports.zip", "application/zip")
        abort(404)

    @app.get("/d/<sid>/pdf-check")
    def pdf_check(sid):
        item, model = load(sid)
        try:
            pipeline.ensure_exportable(model)
        except pipeline.ExportBlocked as e:
            flash(str(e), "error")
            return redirect(url_for("dashboard", sid=sid) + "#export")
        results = export_pdf.check_pdf(export_pdf.to_pdf(model))
        return render_template("pdf_check.html", sid=sid, item=item, results=results)

    return app


app = create_app() if os.environ.get("DOCX_A11Y_WSGI") else None
