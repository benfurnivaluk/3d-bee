extends SceneTree
## Native checks. Run through scripts/test-native.sh, which prepares the assets:
##   godot --headless --path <project> -s tests/selftest.gd

var failures := 0
var checks := 0


func check(ok: bool, what: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		printerr("FAIL ", what)


func near(a: float, b: float, tolerance := 0.0002) -> bool:
	return absf(a - b) <= tolerance


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	_fixtures()
	await _player()
	print("SELFTEST %s: %d checks, %d failures" % ["PASS" if failures == 0 else "FAIL", checks, failures])
	quit(0 if failures == 0 else 1)


func _fixtures() -> void:
	var data = JSON.parse_string(FileAccess.get_file_as_string("res://tests/engine_fixtures.json"))
	for c in data.cases:
		var engine := InteractionEngine.new(c.doc)
		var effects := [engine.start()]
		for e in c.events:
			effects.append(engine.dispatch(e[0], e[1]))
		for i in effects.size():
			check(JSON.stringify(effects[i], "", true) == JSON.stringify(c.effects[i], "", true), "%s: effects of step %d\n  got  %s\n  want %s" % [c.name, i, JSON.stringify(effects[i], "", true), JSON.stringify(c.effects[i], "", true)])
		var scene: Dictionary = c.doc.scenes[0]
		for o in scene.objects:
			var t := PxrGeometry.world_transform(scene, o)
			var m: Array = c.matrices[o.id]
			var got := [t.basis.x.x, t.basis.x.y, t.basis.x.z, 0, t.basis.y.x, t.basis.y.y, t.basis.y.z, 0, t.basis.z.x, t.basis.z.y, t.basis.z.z, 0, t.origin.x, t.origin.y, t.origin.z, 1]
			var ok := true
			for i in 16:
				ok = ok and near(got[i], m[i])
			check(ok, "%s: transform of %s" % [c.name, o.id])
		var solids := PxrGeometry.solid_boxes(c.doc, scene)
		for s in c.stand:
			check(PxrGeometry.can_stand(scene, solids, s[0], s[1]) == s[2] and near(PxrGeometry.support_height(solids, s[0], 1.5, s[1]), s[3]), "%s: standing at %s, %s" % [c.name, s[0], s[1]])
		for p in c.panels:
			for o in scene.objects:
				if o.id == p.id:
					var l := PxrGeometry.panel_layout(o.title, o.body, o.width, p.scale)
					check(Array(l.lines) == p.lines and Array(l.title_lines) == p.titleLines and near(l.height, p.height), "%s: layout of %s" % [c.name, p.id])
	for a in data.animations:
		var pose := PxrGeometry.animation_pose(a.name, a.time, a.seconds)
		check(near(pose.x, a.pose.x) and near(pose.y, a.pose.y) and near(pose.yaw, a.pose.yaw, 0.01) and near(pose.scale, a.pose.scale), "animation %s at %s" % [a.name, a.time])


## Drive the real player scene: load, point, select, grab, teleport, pause.
func _player() -> void:
	if not FileAccess.file_exists("res://experience/experience.json"):
		check(false, "res://experience is missing; run scripts/test-native.sh")
		return
	var main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	await process_frame
	check(main.engine != null, "the experience loads")
	var scene: Dictionary = main.engine.scene()
	for o in scene.objects:
		check(main.builder.nodes.has(o.id), "node for %s" % o.id)
	var start := PxrGeometry.vec(scene.player.position)
	var head: Vector3 = main.player.camera.global_position
	check(near(head.x, start.x, 0.02) and near(head.z, start.z, 0.02), "the visitor starts at the starting position")

	# Aim a stand-in controller at the first group that has a rule and select it.
	var hand := Node3D.new()
	root.add_child(hand)
	var p := {"node": hand, "hand": "test", "ray": main.player.pointers[0].ray, "tip": main.player.pointers[0].tip, "hover": "", "hit": {}, "held": ""}
	p.hand = "mouse_test"
	var target := ""
	for r in main.doc.interactions:
		if r.when.event == "object_selected":
			target = r.when.sourceId
			break
	var centre: Vector3 = main._world_bounds(main.builder.nodes[target]).get_center()
	hand.look_at_from_position(centre + Vector3(0, 0.1, 2.0), centre)
	var hit: Dictionary = main.cast(main.builder.pickables, hand.global_position, -hand.global_basis.z, 8.0)
	check(hit.get("id", "") != "" and main.engine.resolve_source("object_selected", hit.id) == target, "a ray finds %s (hit %s)" % [target, hit.get("id", "nothing")])
	check(main.cast(main.builder.pickables, hand.global_position, -hand.global_basis.z, 0.5).is_empty(), "reach limits selection")
	main.play(main.engine.dispatch("object_selected", hit.id))
	var panel := ""
	for o in scene.objects:
		if o.type == "panel" and o.parentId == target:
			panel = o.id
	if panel != "":
		check(main.builder.nodes[panel].is_visible_in_tree(), "selecting shows the information panel")
		main._process(0.02)
		var facing: Vector3 = main.builder.nodes[panel].global_basis.z
		var to_head: Vector3 = main.player.camera.global_position - main.builder.nodes[panel].global_position
		to_head.y = 0
		check(facing.normalized().dot(to_head.normalized()) > 0.99, "the panel faces the visitor")

	# Teleport: allowed inside the walk area, refused outside it.
	main.player.floor_y = 0.0
	var walk: Dictionary = scene.walkAreas[0]
	check(not main.player.aim_from(Vector3(walk.center[0] + walk.size[0] / 2 + 3, 1.2, walk.center[2]), Vector3(0.1, -1, 0)), "teleport is refused outside the walkable area")
	check(main.player.aim_from(start + Vector3(0, 1.2, 0), Vector3(0, -1, -0.01)), "teleport is allowed at the starting position")
	main.player.eased_teleport(start + Vector3(0.5, 0, 0))
	check(near(main.player.camera.global_position.x, start.x + 0.5, 0.01), "teleport moves the head, not the origin")
	var before: Vector3 = main.player.camera.global_position
	main.player.turn(30)
	check(before.distance_to(main.player.camera.global_position) < 0.001, "snap turn pivots around the head")

	# Pick up, carry and drop.
	for o in scene.objects:
		if o.type == "model" and not o.parentId:
			o.grabbable = true
			var n: Node3D = main.builder.nodes[o.id]
			if not main.builder.pickables.any(func(x): return x.id == o.id):
				continue
			var c2: Vector3 = main._world_bounds(n).get_center()
			hand.look_at_from_position(c2 + Vector3(0, 0.3, 1.5), c2)
			var h2: Dictionary = main.cast(main.builder.pickables, hand.global_position, -hand.global_basis.z, 8.0)
			if h2.get("id", "") != o.id:
				continue
			main.player.pointers.append(p)
			var rest := n.global_position
			main.settings.reach = 8.0
			main._on_grab(p)
			check(p.held == o.id, "gripping picks up %s" % o.id)
			hand.global_position += Vector3(0, 1.0, 0)
			main._animate(0.02)
			check(n.global_position.y > rest.y + 0.3, "a held object follows the hand")
			main._on_release(p)
			for i in 200:
				main._animate(0.02)
			check(near(main._world_bounds(n).position.y, 0.0, 0.02) and main._falling.is_empty(), "a released object lands on the floor (%s)" % main._world_bounds(n).position.y)
			main.player.pointers.erase(p)
			break

	# Pause menu.
	main.toggle_menu()
	check(main.paused and main.ui.is_open and main.ui.pickables.size() > 12, "the pause menu opens")
	for entry in main.ui.pickables:
		if entry.id == "text_scale" and entry.value == 1:
			main.ui.press(entry)
			break
	check(near(main.settings.text_scale, main.doc.settings.accessibility.textScale + 0.25), "text size changes from the menu")
	main.ui.action.emit("resume", null)
	check(not main.paused and not main.ui.is_open, "resume closes the menu")
	main.restart()
	check(main.engine.objectives.is_empty(), "restart clears progress")
	main.queue_free()
	await process_frame
	DirAccess.remove_absolute("user://settings.json")
