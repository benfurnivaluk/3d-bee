extends Node3D
## Loads the bundled experience and connects the engine, scene, player and UI.

const EXPERIENCE := "res://experience/experience.json"
const SETTINGS_FILE := "user://settings.json"
const SUPPORTED_SCHEMA := "1.0.0"

var doc: Dictionary
var engine: InteractionEngine
var builder: SceneBuilder
var scene_root: Node3D
var player: Player
var ui: PlayerUI
var settings := {}
var paused := false
var focused := true

var _solids: Array[AABB] = []
var _animations := {}
var _rest := {}
var _inspect := {}
var _held := {}
var _falling := {}
var _ambience: AudioStreamPlayer
var _narration: AudioStreamPlayer
var _narrating := ""
var _placed := false
var _placed_time := 0.0
var _frame := 0
var _xr: OpenXRInterface


func _ready() -> void:
	player = Player.new()
	add_child(player)
	_ambience = _audio("Ambience")
	_narration = _audio("Master")
	_narration.finished.connect(func(): _narrating = "")
	ui = PlayerUI.new()
	add_child(ui)
	_start_xr()
	var path := EXPERIENCE
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--experience="):
			path = arg.trim_prefix("--experience=")
	var error := load_experience(path)
	if error != "":
		push_error(error)
		ui.settings = {"text_scale": 1.0, "subtitles": true}
		ui.toast("This experience could not start", error, 3600.0)
		return
	player.pointer_pressed.connect(_on_select)
	player.grab_pressed.connect(_on_grab)
	player.grab_released.connect(_on_release)
	player.menu_pressed.connect(toggle_menu)
	ui.action.connect(_on_menu_action)
	restart()


func _audio(bus: String) -> AudioStreamPlayer:
	var a := AudioStreamPlayer.new()
	a.bus = bus
	add_child(a)
	return a


func _start_xr() -> void:
	_xr = XRServer.find_interface("OpenXR") as OpenXRInterface
	if _xr and _xr.is_initialized():
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
		get_viewport().use_xr = true
		_xr.session_focussed.connect(func(): _set_focus(true))
		_xr.session_visible.connect(func(): _set_focus(false))
		_xr.session_stopping.connect(func(): get_tree().quit())
		_xr.pose_recentered.connect(recenter)
		_xr.session_begun.connect(func():
			var rates: Array = _xr.get_available_display_refresh_rates()
			if rates.has(72.0):
				_xr.display_refresh_rate = 72.0)
		player.setup_xr()
	else:
		player.setup_desktop()


## Returns an empty string, or a message for the visitor.
func load_experience(path: String) -> String:
	var text := FileAccess.get_file_as_string(path)
	if text == "":
		return "The experience file is missing from this app."
	var data = JSON.parse_string(text)
	if typeof(data) != TYPE_DICTIONARY:
		return "The experience file is damaged."
	if data.get("schemaVersion", "") != SUPPORTED_SCHEMA:
		return "This app needs an experience made with schema %s." % SUPPORTED_SCHEMA
	doc = data
	var i18n = JSON.parse_string(FileAccess.get_file_as_string("res://i18n.json"))
	ui.strings = i18n.get(doc.settings.language, i18n.en) if i18n else {}
	var c: Dictionary = doc.settings.comfort
	var a: Dictionary = doc.settings.accessibility
	settings = {"text_scale": a.textScale, "reach": a.interactionReach, "master_volume": a.masterVolume, "effects_volume": a.effectsVolume, "ambience_volume": a.ambienceVolume, "subtitles": a.subtitles, "snap_degrees": c.snapTurnDegrees, "smooth": c.smoothMovement, "seated": c.posture == "seated"}
	_load_settings()
	player.seated_eye_height = c.seatedEyeHeight
	ui.settings = settings
	_apply_settings()
	if _xr and _xr.is_initialized():
		_xr.render_target_size_multiplier = {"performance": 0.9, "balanced": 1.0, "quality": 1.15}[doc.settings.quality]
	return ""


## Visitor preferences survive restarts. An update with a new default resets them.
func _load_settings() -> void:
	var saved = JSON.parse_string(FileAccess.get_file_as_string(SETTINGS_FILE)) if FileAccess.file_exists(SETTINGS_FILE) else null
	if typeof(saved) == TYPE_DICTIONARY and saved.get("defaults", {}).hash() == JSON.parse_string(JSON.stringify(settings)).hash():
		for k in settings:
			if saved.values.has(k) and typeof(saved.values[k]) == typeof(JSON.parse_string(JSON.stringify(settings[k]))):
				settings[k] = saved.values[k]
	else:
		_save_settings(settings.duplicate())


func _save_settings(defaults = null) -> void:
	if defaults == null:
		var saved = JSON.parse_string(FileAccess.get_file_as_string(SETTINGS_FILE)) if FileAccess.file_exists(SETTINGS_FILE) else null
		defaults = saved.defaults if saved else settings
	var f := FileAccess.open(SETTINGS_FILE, FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify({"defaults": defaults, "values": settings}))


func _apply_settings() -> void:
	player.snap_degrees = settings.snap_degrees
	player.smooth_movement = settings.smooth
	player.seated = settings.seated
	for bus in [["Master", "master_volume"], ["Effects", "effects_volume"], ["Ambience", "ambience_volume"]]:
		var i := AudioServer.get_bus_index(bus[0])
		AudioServer.set_bus_volume_db(i, linear_to_db(maxf(0.0001, settings[bus[1]])))
		AudioServer.set_bus_mute(i, settings[bus[1]] <= 0.001)


func restart() -> void:
	engine = InteractionEngine.new(doc)
	_set_paused(false)
	_enter_scene()
	ui.toast(doc.title, ui.t("hint"), 9.0)
	play(engine.start())


func _enter_scene() -> void:
	_stop_narration()
	_animations.clear()
	_rest.clear()
	_inspect.clear()
	_held.clear()
	_falling.clear()
	for p in player.pointers:
		p.held = ""
		p.hover = ""
	if scene_root:
		scene_root.queue_free()
	var scene := engine.scene()
	builder = SceneBuilder.new()
	scene_root = builder.build(doc, scene, engine, settings.text_scale)
	add_child(scene_root)
	_solids = PxrGeometry.solid_boxes(doc, scene)
	player.stand_check = func(x: float, z: float) -> bool: return PxrGeometry.can_stand(scene, _solids, x, z)
	player.fade = 1.0
	recenter()
	_play_ambience(scene.environment)


func recenter() -> void:
	if engine:
		var start: Dictionary = engine.scene().player
		player.place(PxrGeometry.vec(start.position), start.rotationY)


func _asset(id: String) -> Dictionary:
	for a in doc.assets:
		if a.id == id:
			return a
	return {}


func _stream(id, loop := false) -> AudioStream:
	var a: Dictionary = _asset(id) if id else {}
	if a.is_empty():
		return null
	var s := load(SceneBuilder.asset_path(a)) as AudioStream
	if s and loop:
		if s is AudioStreamWAV:
			s.loop_mode = AudioStreamWAV.LOOP_FORWARD
			s.loop_end = int(s.get_length() * s.mix_rate)
		else:
			s.loop = true
	return s


func _play_ambience(env: Dictionary) -> void:
	_ambience.stop()
	var s := _stream(env.ambienceAssetId, true)
	if s:
		_ambience.stream = s
		_ambience.volume_db = linear_to_db(maxf(0.0001, env.ambienceVolume))
		_ambience.play()


func _stop_narration() -> void:
	_narration.stop()
	_narrating = ""
	ui.stop_subtitles()


## Play back the effects returned by the engine.
func play(effects: Array) -> void:
	for e in effects:
		match e.type:
			"panel", "visible":
				var n: Node3D = builder.nodes.get(e.targetId)
				if n:
					n.visible = e.visible
					_narrate(n.get_meta("object"), e.visible)
			"inspect": _set_inspect(e.targetId, e.active)
			"sound": _play_sound(e.assetId, e.volume)
			"animate":
				var n: Node3D = builder.nodes.get(e.targetId)
				if n:
					_finish_animation(e.targetId)
					_rest[e.targetId] = n.transform
					_animations[e.targetId] = {"name": e.animation, "seconds": e.seconds, "time": 0.0}
			"teleport": player.eased_teleport(PxrGeometry.vec(e.position), e.rotationY)
			"scene": _enter_scene()
			"objective":
				for o in doc.objectives:
					if o.id == e.objectiveId:
						ui.toast(o.title, "%s %d / %d" % [ui.t("completed"), engine.objectives.size(), doc.objectives.size()], 3.0)
			"completed": ui.toast(doc.title, e.message, 10.0)


func _narrate(o: Dictionary, shown: bool) -> void:
	if o.type != "panel" or not o.narrationAssetId:
		return
	if not shown:
		if _narrating == o.id:
			_stop_narration()
		return
	var s := _stream(o.narrationAssetId)
	if s:
		_stop_narration()
		_narrating = o.id
		_narration.stream = s
		_narration.play()
		ui.subtitles(o.narrationText, s.get_length())


func _play_sound(id: String, volume: float) -> void:
	var s := _stream(id)
	if s:
		var a := _audio("Effects")
		a.stream = s
		a.volume_db = linear_to_db(maxf(0.0001, volume))
		a.finished.connect(a.queue_free)
		a.play()


func _set_focus(value: bool) -> void:
	focused = value
	if not value and not paused:
		toggle_menu()


func toggle_menu() -> void:
	_set_paused(not paused)
	if paused:
		ui.open(player.camera)


func _set_paused(value: bool) -> void:
	paused = value
	player.can_move = not value
	_ambience.stream_paused = value
	_narration.stream_paused = value
	if scene_root:
		scene_root.process_mode = Node.PROCESS_MODE_DISABLED if value else Node.PROCESS_MODE_INHERIT
	if not value:
		ui.close()


func _on_menu_action(name: String, value: Variant) -> void:
	match name:
		"resume": _set_paused(false)
		"recenter":
			recenter()
			_set_paused(false)
		"restart": restart()
		"exit": get_tree().quit()
		"subtitles", "smooth", "seated":
			settings[name] = not settings[name]
			if name == "subtitles" and not settings.subtitles:
				ui.stop_subtitles()
		"text_scale": settings.text_scale = clampf(settings.text_scale + value * 0.25, 0.75, 2.0)
		"reach": settings.reach = clampf(settings.reach + value, 1.0, 20.0)
		"snap_degrees":
			var steps := [15, 30, 45, 90]
			settings.snap_degrees = steps[clampi(steps.find(int(settings.snap_degrees)) + value, 0, 3)]
		_: settings[name] = clampf(snappedf(settings[name] + value * 0.1, 0.1), 0.0, 1.0)
	if name in ["resume", "recenter", "restart", "exit"]:
		return
	if name == "text_scale":
		builder.set_text_scale(settings.text_scale)
	_apply_settings()
	if name == "seated":
		player.apply_height()
	_save_settings()
	ui.refresh()


## Nearest thing along a ray. Uses oriented boxes, so no physics engine is needed.
static func cast(entries: Array[Dictionary], origin: Vector3, direction: Vector3, reach: float) -> Dictionary:
	var best := {}
	var nearest := reach
	for p in entries:
		var n: Node3D = p.node
		if not n.is_visible_in_tree():
			continue
		var inverse := n.global_transform.affine_inverse()
		var o := inverse * origin
		var d := inverse.basis * direction # keeps world units along the ray
		var box: AABB = p.box
		var enter := 0.0
		var leave := nearest
		var hit := true
		for i in 3:
			if absf(d[i]) < 1e-9:
				if o[i] < box.position[i] or o[i] > box.end[i]:
					hit = false
					break
				continue
			var a: float = (box.position[i] - o[i]) / d[i]
			var b: float = (box.end[i] - o[i]) / d[i]
			enter = maxf(enter, minf(a, b))
			leave = minf(leave, maxf(a, b))
			if enter > leave:
				hit = false
				break
		if hit and enter > 0.0 and enter < nearest:
			nearest = enter
			best = {"entry": p, "distance": enter, "id": p.id}
	return best


func _aim(p: Dictionary) -> void:
	var from: Vector3 = p.node.global_position
	var dir: Vector3 = -p.node.global_basis.z.normalized()
	if p.hand == "mouse" and player.camera.is_inside_tree():
		dir = player.camera.project_ray_normal(get_viewport().get_mouse_position())
	if ui.is_open:
		p.hit = cast(ui.pickables, from, dir, 10.0)
		p.hover = ""
		player.show_ray(p, p.hit.get("distance", 2.0), not p.hit.is_empty())
		return
	p.hit = cast(builder.pickables, from, dir, settings.reach)
	var id: String = p.hit.get("id", "")
	var active := id != "" and engine.is_interactive(id)
	if active and p.hover != id:
		player.buzz(p, 0.1)
	p.hover = id if active else ""
	player.show_ray(p, p.hit.get("distance", minf(settings.reach, 3.0)), active)


func _on_select(p: Dictionary) -> void:
	_aim(p)
	if ui.is_open:
		if not p.hit.is_empty():
			player.buzz(p)
			ui.press(p.hit.entry)
		return
	if paused:
		return
	if engine.inspecting != "" or p.hit.get("id", "") != "":
		var id: String = p.hit.get("id", "")
		if engine.is_interactive(id):
			player.buzz(p)
		play(engine.dispatch("object_selected", id))


func _on_grab(p: Dictionary) -> void:
	if paused or ui.is_open or engine.inspecting != "":
		return
	_aim(p)
	var id := engine.resolve_grabbable(p.hit.get("id", ""))
	if id == "" or _held.values().any(func(h): return h.id == id):
		return
	_finish_animation(id)
	_falling.erase(id)
	var n: Node3D = builder.nodes[id]
	p.held = id
	# Bring distant objects within reach instead of leaving them at the ray's end.
	var offset: Transform3D = p.node.global_transform.affine_inverse() * n.global_transform
	if offset.origin.length() > 0.7:
		offset.origin = offset.origin.normalized() * 0.7
	_held[p.hand] = {"id": id, "node": n, "offset": offset}
	player.buzz(p, 0.4)
	play(engine.dispatch("object_grabbed", id))


func _on_release(p: Dictionary) -> void:
	if not _held.has(p.hand):
		return
	var id: String = _held[p.hand].id
	_held.erase(p.hand)
	p.held = ""
	_falling[id] = 0.0
	play(engine.dispatch("object_released", id))


## Bounds of everything visible under a node. Hidden panels do not count.
func _world_bounds(root: Node3D) -> AABB:
	var out := AABB()
	var first := true
	for p in builder.pickables:
		if (p.node == root or root.is_ancestor_of(p.node)) and p.node.is_visible_in_tree():
			var b: AABB = p.node.global_transform * (p.box as AABB)
			out = b if first else out.merge(b)
			first = false
	return out


func _set_inspect(id: String, active: bool) -> void:
	var n: Node3D = builder.nodes.get(id)
	if n == null:
		return
	if active:
		_finish_animation(id)
		var b := _world_bounds(n)
		var size := maxf(0.01, b.size[b.size.max_axis_index()])
		var cam := player.camera
		var forward := -cam.global_basis.z
		var at := cam.global_position + forward * 0.8
		at.y = clampf(at.y, cam.global_position.y - 0.4, cam.global_position.y + 0.2)
		_inspect = {"id": id, "node": n, "rest": n.global_transform, "center": b.get_center(), "at": at, "scale": clampf(0.38 / size, 0.05, 6.0), "time": 0.0, "leaving": false}
	elif not _inspect.is_empty():
		_inspect.leaving = true
		_inspect.time = minf(_inspect.time, 0.4)


func _finish_animation(id: String) -> void:
	if _animations.has(id):
		builder.nodes[id].transform = _rest[id]
		_animations.erase(id)


func _process(delta: float) -> void:
	if engine == null:
		return
	_frame += 1
	if player.xr_active and not _placed:
		# Tracking starts a moment after launch, so place the visitor again then.
		_placed_time += delta
		if (player.camera.position.length() > 0.1 and _placed_time > 0.3) or _placed_time > 3.0:
			_placed = true
			recenter()
	player.update(delta)
	ui.update(delta, player.camera, paused)
	for i in player.pointers.size():
		if (_frame + i) % 2 == 0 or player.pointers.size() == 1:
			_aim(player.pointers[i])
	if ui.is_open:
		var entry := {}
		for p in player.pointers:
			if not p.hit.is_empty():
				entry = p.hit.entry
		ui.hover(entry)
	if paused:
		return
	_animate(delta)
	for n in builder.face_user:
		if n.is_visible_in_tree():
			var away: Vector3 = n.global_position - player.camera.global_position
			away.y = 0
			if away.length() > 0.05:
				var o: Dictionary = n.get_meta("object")
				var s: Vector3 = PxrGeometry.vec(o.scale)
				if n.get_parent() is Node3D:
					s *= n.get_parent().global_basis.get_scale()
				if o.type == "panel":
					s *= PxrGeometry.panel_distance_scale(away.length())
				n.global_basis = Basis.looking_at(away.normalized(), Vector3.UP).scaled_local(s)


func _animate(delta: float) -> void:
	for id in _animations.keys():
		var a: Dictionary = _animations[id]
		var n: Node3D = builder.nodes[id]
		var rest: Transform3D = _rest[id]
		a.time += delta
		if a.time >= a.seconds:
			_finish_animation(id)
			continue
		var pose := PxrGeometry.animation_pose(a.name, a.time / a.seconds, a.seconds)
		n.transform = Transform3D(Basis(Vector3.UP, deg_to_rad(pose.yaw)) * rest.basis * pose.scale, rest.origin + Vector3(pose.x, pose.y, 0))
	for h in _held.values():
		for p in player.pointers:
			if p.held == h.id:
				h.node.global_transform = p.node.global_transform * h.offset
	for id in _falling.keys():
		var n: Node3D = builder.nodes[id]
		var b := _world_bounds(n)
		var c := b.get_center()
		var surface := maxf(PxrGeometry.support_height(PxrGeometry.solid_boxes(doc, engine.scene(), id), c.x, b.position.y + 0.02, c.z), player.floor_y)
		_falling[id] += 9.8 * delta
		var drop := minf(_falling[id] * delta, b.position.y - surface)
		n.global_position.y -= drop
		if b.position.y - drop <= surface + 0.001:
			_falling.erase(id)
	if not _inspect.is_empty():
		_inspect.time += -delta if _inspect.leaving else delta
		var k := smoothstep(0.0, 0.4, _inspect.time)
		if _inspect.leaving and _inspect.time <= 0.0:
			_inspect.node.global_transform = _inspect.rest
			_inspect = {}
			return
		var rest: Transform3D = _inspect.rest
		var s := lerpf(1.0, _inspect.scale, k)
		var turn := Basis(Vector3.UP, maxf(0.0, _inspect.time - 0.4) * 0.6 if not _inspect.leaving else 0.0)
		var centre: Vector3 = _inspect.center.lerp(_inspect.at, k)
		var basis := turn * Basis.from_scale(Vector3.ONE * s)
		_inspect.node.global_transform = Transform3D(basis * rest.basis, centre + basis * (rest.origin - _inspect.center))
