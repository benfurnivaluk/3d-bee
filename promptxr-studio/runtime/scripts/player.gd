class_name Player
extends XROrigin3D
## Head, controllers, pointing, teleport, snap turn and optional walking.

signal pointer_pressed(pointer: Dictionary)
signal grab_pressed(pointer: Dictionary)
signal grab_released(pointer: Dictionary)
signal menu_pressed

const STICK_ON := 0.7
const STICK_OFF := 0.35
const WALK_SPEED := 1.6

var camera: XRCamera3D
var pointers: Array[Dictionary] = []
var xr_active := false
var can_move := true
var snap_degrees := 30.0
var smooth_movement := false
var seated := false
var seated_eye_height := 1.5
var floor_y := 0.0
var stand_check := func(_x: float, _z: float) -> bool: return true
var fade := 0.0

var _marker: MeshInstance3D
var _marker_material: StandardMaterial3D
var _arc: MeshInstance3D
var _arc_mesh := ImmediateMesh.new()
var _arc_material: StandardMaterial3D
var _fade_material: StandardMaterial3D
var _fade_quad: MeshInstance3D
var _aiming := {}
var _target := Vector3.ZERO
var _target_ok := false
var _turned := {}
var _look := Vector2.ZERO


func _ready() -> void:
	camera = XRCamera3D.new()
	camera.near = 0.05
	camera.far = 250.0
	camera.position = Vector3(0, 1.6, 0)
	add_child(camera)
	camera.make_current()
	_fade_material = _unshaded(Color(0, 0, 0, 0))
	_fade_material.no_depth_test = true
	_fade_material.render_priority = 100
	_fade_quad = _add_mesh(camera, SceneBuilder.quad(Vector2(2, 2)), _fade_material)
	_fade_quad.position.z = -0.15
	_fade_quad.visible = false
	_marker_material = _unshaded(Color(0.3, 0.8, 1, 0.8))
	var ring := TorusMesh.new()
	ring.inner_radius = 0.2
	ring.outer_radius = 0.25
	_marker = _add_mesh(self, ring, _marker_material)
	_marker.top_level = true
	_marker.visible = false
	_arc_material = _unshaded(Color(0.3, 0.8, 1, 0.8))
	_arc = _add_mesh(self, _arc_mesh, _arc_material)
	_arc.top_level = true
	_arc.custom_aabb = AABB(Vector3.ONE * -100, Vector3.ONE * 200)


static func _unshaded(color: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	m.albedo_color = color
	return m


static func _add_mesh(parent: Node3D, mesh: Mesh, material: Material) -> MeshInstance3D:
	var n := MeshInstance3D.new()
	n.mesh = mesh
	n.material_override = material
	n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(n)
	return n


func setup_xr() -> void:
	xr_active = true
	for hand in ["left", "right"]:
		var c := XRController3D.new()
		c.tracker = "%s_hand" % hand
		c.pose = &"aim"
		add_child(c)
		var body := CapsuleMesh.new()
		body.radius = 0.018
		body.height = 0.12
		var shell := StandardMaterial3D.new()
		shell.albedo_color = Color("#2b2f36") if hand == "left" else Color("#3c424c")
		var grip := _add_mesh(c, body, shell)
		grip.rotation.x = PI / 2
		grip.position.z = 0.05
		var p := _pointer(c, hand)
		c.button_pressed.connect(func(b): _on_button(p, b, true))
		c.button_released.connect(func(b): _on_button(p, b, false))


## Mouse and keyboard fallback, used on a desktop for testing.
func setup_desktop() -> void:
	_pointer(camera, "mouse")
	pointers[0].ray.visible = false


func _pointer(node: Node3D, hand: String) -> Dictionary:
	var ray := _add_mesh(node, SceneBuilder.box(Vector3(0.004, 0.004, 1)), _unshaded(Color(1, 1, 1, 0.5)))
	var dot := SphereMesh.new()
	dot.radius = 0.01
	dot.height = 0.02
	dot.radial_segments = 12
	dot.rings = 6
	var tip := _add_mesh(node, dot, _unshaded(Color(1, 1, 1, 0.9)))
	var p := {"node": node, "hand": hand, "ray": ray, "tip": tip, "hover": "", "hit": {}, "held": ""}
	pointers.append(p)
	return p


func show_ray(p: Dictionary, length: float, active: bool) -> void:
	var color := Color(1, 0.75, 0.3, 0.9) if active else Color(1, 1, 1, 0.45)
	p.ray.material_override.albedo_color = color
	p.tip.material_override.albedo_color = color
	p.ray.scale.z = length
	p.ray.position.z = -length / 2.0
	p.tip.position.z = -length
	var shown: bool = p.node is XRController3D and p.node.get_has_tracking_data() and not _aiming.has(p.hand)
	p.ray.visible = shown
	p.tip.visible = shown


func _on_button(p: Dictionary, button: String, down: bool) -> void:
	match button:
		"trigger_click":
			if down: pointer_pressed.emit(p)
		"grip_click":
			if down: grab_pressed.emit(p)
			else: grab_released.emit(p)
		"menu_button", "by_button":
			if down: menu_pressed.emit()


func buzz(p: Dictionary, strength := 0.25) -> void:
	if p.node is XRController3D:
		p.node.trigger_haptic_pulse("haptic", 0.0, strength, 0.04, 0.0)


## Put the visitor's head above a floor position. A null yaw keeps the direction.
func place(at: Vector3, yaw = null) -> void:
	if yaw != null:
		var head_yaw := camera.transform.basis.get_euler(EULER_ORDER_YXZ).y
		rotation = Vector3(0, deg_to_rad(yaw) - head_yaw, 0)
	var head := camera.position
	head.y = 0
	floor_y = at.y
	global_position = at - global_basis * head
	apply_height()


func apply_height() -> void:
	var lift := 0.0
	if seated and xr_active and camera.position.y > 0.2:
		lift = seated_eye_height - camera.position.y
	global_position.y = floor_y + lift


func turn(degrees: float) -> void:
	var pivot := camera.global_position
	var r := Basis(Vector3.UP, deg_to_rad(degrees))
	global_transform = Transform3D(r * global_basis, pivot + r * (global_position - pivot))


func eased_teleport(at: Vector3, yaw = null) -> void:
	fade = 1.0
	place(at, yaw)


func update(delta: float) -> void:
	fade = move_toward(fade, 0.0, delta * 4.0)
	_fade_quad.visible = fade > 0.001
	_fade_material.albedo_color.a = fade
	if xr_active:
		_update_sticks(delta)


func _update_sticks(delta: float) -> void:
	for p in pointers:
		var stick: Vector2 = p.node.get_vector2("primary")
		var walks: bool = smooth_movement and p.hand == "left"
		if not can_move:
			_cancel_aim(p.hand)
			continue
		if walks:
			_walk(stick, delta)
			continue
		if absf(stick.x) > STICK_ON and absf(stick.x) > absf(stick.y) and not _turned.get(p.hand, false) and not _aiming.has(p.hand):
			_turned[p.hand] = true
			turn(-signf(stick.x) * snap_degrees)
		elif absf(stick.x) < STICK_OFF:
			_turned[p.hand] = false
		if stick.y > STICK_ON and absf(stick.y) > absf(stick.x):
			_aiming[p.hand] = true
		if _aiming.has(p.hand):
			if stick.length() < STICK_OFF:
				_aiming.erase(p.hand)
				_marker.visible = false
				_arc.visible = false
				if _target_ok:
					eased_teleport(_target)
			else:
				aim_from(p.node.global_position, -p.node.global_basis.z)


func _cancel_aim(hand: String) -> void:
	if _aiming.has(hand):
		_aiming.erase(hand)
		_marker.visible = false
		_arc.visible = false


## Follow a thrown arc to the floor and show whether the spot is allowed.
func aim_from(origin: Vector3, direction: Vector3) -> bool:
	var points := PackedVector3Array([origin])
	var velocity := direction.normalized() * 6.5
	var at := origin
	_target_ok = false
	for i in 80:
		var next := at + velocity * 0.03
		velocity.y -= 9.8 * 0.03
		if next.y <= floor_y:
			var t := (at.y - floor_y) / maxf(0.0001, at.y - next.y)
			at = at.lerp(next, t)
			points.append(at)
			_target = Vector3(at.x, floor_y, at.z)
			_target_ok = stand_check.call(at.x, at.z)
			break
		at = next
		points.append(at)
	var color := Color(0.35, 0.85, 1, 0.85) if _target_ok else Color(1, 0.35, 0.3, 0.7)
	_marker_material.albedo_color = color
	_arc_material.albedo_color = color
	_marker.global_position = Vector3(at.x, floor_y + 0.02, at.z)
	_marker.visible = true
	_arc.visible = true
	_arc_mesh.clear_surfaces()
	_arc_mesh.surface_begin(Mesh.PRIMITIVE_TRIANGLE_STRIP)
	var side := direction.cross(Vector3.UP).normalized() * 0.008
	for q in points:
		_arc_mesh.surface_add_vertex(q - side)
		_arc_mesh.surface_add_vertex(q + side)
	_arc_mesh.surface_end()
	return _target_ok


func _walk(stick: Vector2, delta: float) -> void:
	if stick.length() < 0.15:
		return
	var forward := -camera.global_basis.z
	forward.y = 0
	forward = forward.normalized()
	var step := (forward * stick.y + forward.cross(Vector3.UP) * stick.x) * WALK_SPEED * delta
	var head := camera.global_position
	# Try each axis alone too, so visitors slide along edges.
	for s in [step, Vector3(step.x, 0, 0), Vector3(0, 0, step.z)]:
		if stand_check.call(head.x + s.x, head.z + s.z):
			global_position += s
			return


func _unhandled_input(event: InputEvent) -> void:
	if xr_active:
		return
	if event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_RIGHT:
		_look -= event.relative * 0.004
		_look.y = clampf(_look.y, -1.4, 1.4)
		camera.rotation = Vector3(_look.y, _look.x, 0)
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT and event.pressed:
		pointer_pressed.emit(pointers[0])
	elif event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		menu_pressed.emit()


func _process(delta: float) -> void:
	if not xr_active and can_move:
		_walk(Vector2(Input.get_axis("ui_left", "ui_right"), Input.get_axis("ui_down", "ui_up")), delta)
