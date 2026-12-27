class_name PlayerUI
extends Node3D
## Pause menu, short messages and subtitles, all as readable world-space panels.

signal action(name: String, value: Variant)

var strings: Dictionary
var settings: Dictionary
## Clickable parts of the open menu: {id, node, box}
var pickables: Array[Dictionary] = []
var is_open := false

var _menu: Node3D
var _toast: Node3D
var _toast_time := 0.0
var _subtitle: Node3D
var _subtitle_parts := []
var _subtitle_time := 0.0
var _subtitle_length := 0.0
var _subtitle_index := -1
var _fps: Label3D
var _fps_time := 0.0


func t(key: String) -> String:
	return strings.get(key, key)


func open(camera: Camera3D) -> void:
	close()
	is_open = true
	_toast_time = 0.0 # a message must not cover the menu
	_menu = Node3D.new()
	add_child(_menu)
	var forward := -camera.global_basis.z
	forward.y = 0
	if forward.length() < 0.01:
		forward = Vector3.FORWARD
	forward = forward.normalized()
	_menu.global_position = camera.global_position + forward * 1.35 + Vector3(0, -0.05, 0)
	_menu.look_at(_menu.global_position + forward, Vector3.UP)
	_fill()


func close() -> void:
	is_open = false
	pickables.clear()
	_fps = null
	if _menu:
		_menu.queue_free()
		_menu = null


func refresh() -> void:
	if not is_open:
		return
	pickables.clear()
	for c in _menu.get_children():
		c.free()
	_fill()


func _fill() -> void:
	var backing := StandardMaterial3D.new()
	backing.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	backing.albedo_color = Color("#10182b")
	var back := MeshInstance3D.new()
	back.mesh = SceneBuilder.box(Vector3(1.5, 1.1, 0.02))
	back.material_override = backing
	back.position.y = 0.06
	_menu.add_child(back)
	SceneBuilder.label(_menu, t("paused"), 0.075, Color.WHITE, Vector3(0, 0.52, 0.015))
	var y := 0.37
	for b in [["resume", -0.36, "#2f7d4f"], ["recenter", 0.36, "#31507a"]]:
		_button(b[0], t(b[0]), Vector3(b[1], y, 0), 0.68, Color(b[2]))
	y -= 0.15
	for b in [["restart", -0.36, "#31507a"], ["exit", 0.36, "#8d3b35"]]:
		_button(b[0], t(b[0]), Vector3(b[1], y, 0), 0.68, Color(b[2]))
	y -= 0.15
	var s := settings
	_stepper("text_scale", t("text_size"), "%d%%" % roundi(s.text_scale * 100), Vector2(-0.36, y))
	_stepper("reach", t("reach"), "%.1f m" % s.reach, Vector2(0.36, y))
	y -= 0.13
	_stepper("master_volume", t("volume"), "%d%%" % roundi(s.master_volume * 100), Vector2(-0.36, y))
	_stepper("ambience_volume", t("ambience"), "%d%%" % roundi(s.ambience_volume * 100), Vector2(0.36, y))
	y -= 0.13
	_stepper("effects_volume", t("effects"), "%d%%" % roundi(s.effects_volume * 100), Vector2(-0.36, y))
	_stepper("snap_degrees", t("snap_turn"), "%d°" % roundi(s.snap_degrees), Vector2(0.36, y))
	y -= 0.14
	_button("subtitles", "%s: %s" % [t("subtitles"), t("on") if s.subtitles else t("off")], Vector3(-0.48, y, 0), 0.44, Color("#3d4760"))
	_button("smooth", "%s: %s" % [t("smooth"), t("on") if s.smooth else t("off")], Vector3(0, y, 0), 0.48, Color("#3d4760"))
	_button("seated", t("seated") if s.seated else t("standing"), Vector3(0.48, y, 0), 0.44, Color("#3d4760"))
	_fps = SceneBuilder.label(_menu, "", 0.026, Color("#9fb0cf"), Vector3(0, y - 0.095, 0.015))


func _button(id: String, text: String, at: Vector3, width: float, color: Color, value: Variant = null) -> void:
	var n := Node3D.new()
	n.position = at + Vector3(0, 0, 0.025)
	_menu.add_child(n)
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = color
	var face := MeshInstance3D.new()
	face.mesh = SceneBuilder.box(Vector3(width, 0.11, 0.03))
	face.material_override = m
	n.add_child(face)
	# Long translations shrink to fit their button.
	var size := minf(0.04, width * 0.92 / maxf(1.0, text.length() * 0.53))
	SceneBuilder.label(n, text, size, Color.WHITE, Vector3(0, 0, 0.018))
	pickables.append({"id": id, "node": n, "box": AABB(Vector3(-width / 2, -0.055, -0.015), Vector3(width, 0.11, 0.03)), "value": value, "material": m, "color": color})


func _stepper(id: String, text: String, value: String, at: Vector2) -> void:
	_button(id, "-", Vector3(at.x - 0.29, at.y, 0), 0.1, Color("#3d4760"), -1)
	_button(id, "+", Vector3(at.x + 0.29, at.y, 0), 0.1, Color("#3d4760"), 1)
	SceneBuilder.label(_menu, text, minf(0.03, 0.44 / maxf(1.0, text.length() * 0.53)), Color("#c9d4ea"), Vector3(at.x, at.y + 0.024, 0.015))
	SceneBuilder.label(_menu, value, 0.036, Color.WHITE, Vector3(at.x, at.y - 0.022, 0.015))


func hover(entry: Dictionary) -> void:
	for p in pickables:
		p.material.albedo_color = p.color.lightened(0.25) if p == entry else p.color


func press(entry: Dictionary) -> void:
	action.emit(entry.id, entry.value)


func toast(title: String, body: String, seconds: float) -> void:
	if _toast:
		_toast.queue_free()
	_toast = Node3D.new()
	add_child(_toast)
	SceneBuilder.panel(_toast, title, body, 0.85, Color("#10182b"), Color.WHITE, settings.text_scale)
	_toast.set_meta("placed", false)
	_toast_time = seconds


## Show narration text in step with the length of the recording.
func subtitles(text: String, seconds: float) -> void:
	stop_subtitles()
	if text.strip_edges() == "" or not settings.subtitles:
		return
	_subtitle_parts = split_subtitles(text)
	_subtitle_length = seconds
	_subtitle_time = 0.0


func stop_subtitles() -> void:
	_subtitle_parts = []
	_subtitle_index = -1
	if _subtitle:
		_subtitle.queue_free()
		_subtitle = null


static func split_subtitles(text: String) -> Array:
	var total := 0
	var parts := []
	for line in PxrGeometry.wrap_text(text.replace("\n", " "), 76 * 0.53, 1.0):
		total += line.length()
		parts.append([line, total])
	for p in parts:
		p[1] = float(p[1]) / total
	return parts


func update(delta: float, camera: Camera3D, paused: bool) -> void:
	if _fps:
		_fps_time -= delta
		if _fps_time <= 0.0:
			_fps_time = 0.5
			_fps.text = "%d fps" % Engine.get_frames_per_second()
	if _toast:
		_follow(_toast, camera, delta, 1.7, 0.5)
		_toast_time -= delta
		if _toast_time <= 0.0:
			_toast.queue_free()
			_toast = null
	if paused or _subtitle_parts.is_empty():
		return
	_subtitle_time += delta
	var progress := _subtitle_time / maxf(0.1, _subtitle_length)
	if progress >= 1.0:
		stop_subtitles()
		return
	for i in _subtitle_parts.size():
		if progress <= _subtitle_parts[i][1]:
			if i != _subtitle_index:
				_subtitle_index = i
				if _subtitle:
					_subtitle.free()
				_subtitle = Node3D.new()
				add_child(_subtitle)
				SceneBuilder.panel(_subtitle, "", _subtitle_parts[i][0], 1.15, Color("#000000"), Color.WHITE, settings.text_scale)
				_subtitle.set_meta("placed", false)
			break
	if _subtitle:
		_follow(_subtitle, camera, delta, 1.5, -0.45)


## Drift with the head instead of locking to it, which is more comfortable.
func _follow(n: Node3D, camera: Camera3D, delta: float, distance: float, height: float) -> void:
	var forward := -camera.global_basis.z
	forward.y = 0
	if forward.length() < 0.05:
		return
	forward = forward.normalized()
	var target := camera.global_position + forward * distance + Vector3(0, height, 0)
	if not n.get_meta("placed"):
		n.global_position = target
		n.set_meta("placed", true)
	n.global_position = n.global_position.lerp(target, 1.0 - exp(-3.0 * delta))
	var away := n.global_position - camera.global_position
	away.y = 0
	if away.length() > 0.01:
		n.look_at(n.global_position + away, Vector3.UP)
