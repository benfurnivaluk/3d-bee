extends SceneTree
## Render the player to PNG files: godot --path <project> -s tests/screenshot.gd -- --out=<folder>/<name>
## With an OpenXR runtime present it checks the stereo session instead.

func _initialize() -> void:
	_run.call_deferred()


func _shot(path: String) -> void:
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(path)


func _run() -> void:
	var out := "shot"
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="):
			out = a.trim_prefix("--out=")
	var main = load("res://main.tscn").instantiate()
	root.add_child(main)
	for i in 30:
		await process_frame
	if main.player.xr_active:
		await _xr(main)
		return
	main.ui._toast_time = 0.0
	await process_frame
	await process_frame
	await _shot(out + "-start.png")
	for r in main.doc.interactions:
		if r.when.event == "object_selected":
			main.play(main.engine.dispatch("object_selected", r.when.sourceId))
			break
	for i in 5:
		await process_frame
	await _shot(out + "-selected.png")
	main.toggle_menu()
	for i in 5:
		await process_frame
	await _shot(out + "-menu.png")
	quit()


func _xr(main) -> void:
	var xr: OpenXRInterface = XRServer.find_interface("OpenXR")
	for i in 60:
		await process_frame
	var hands := 0
	for p in main.player.pointers:
		hands += 1 if p.node is XRController3D else 0
	var start := PxrGeometry.vec(main.engine.scene().player.position)
	var head: Vector3 = main.player.camera.global_position
	print("XRCHECK views=%d size=%s refresh=%s controllers=%d head=%s start=%s placed=%s runtime=%s" % [xr.get_view_count(), xr.get_render_target_size(), xr.display_refresh_rate, hands, head, start, Vector2(head.x - start.x, head.z - start.z).length() < 0.05, xr.get_system_info()])
	quit()
