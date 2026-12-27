class_name SceneBuilder
extends RefCounted
## Turns one scene of the experience document into Godot nodes.

const ASSET_DIR := "res://experience/assets/"
const INSTANCE_THRESHOLD := 3

var doc: Dictionary
var scene: Dictionary
var root: Node3D
var nodes := {}
## Everything a ray can hit: {id, node, box}. Room walls have an empty id.
var pickables: Array[Dictionary] = []
var face_user: Array[Node3D] = []
var text_scale := 1.0
var _assets := {}
var _parents := {}


static func asset_path(asset: Dictionary) -> String:
	return ASSET_DIR + String(asset.uri).get_file()


func build(experience: Dictionary, scene_data: Dictionary, engine: InteractionEngine, scale: float) -> Node3D:
	doc = experience
	scene = scene_data
	text_scale = scale
	for a in doc.assets:
		_assets[a.id] = a
	root = Node3D.new()
	root.name = "Scene"
	root.add_child(_environment(scene.environment))
	root.add_child(_sun(scene.environment))
	for o in scene.objects:
		if o.parentId:
			_parents[o.parentId] = true
	var instanced := _build_instances()
	for o in scene.objects:
		var n := Node3D.new()
		n.name = o.id
		n.transform = PxrGeometry.transform_of(o)
		n.visible = engine.is_shown(o.id)
		n.set_meta("object", o)
		nodes[o.id] = n
		if not instanced.has(o.id):
			_fill(n, o)
	for o in scene.objects:
		var parent: Node3D = nodes.get(o.parentId) if o.parentId and nodes.has(o.parentId) else root
		parent.add_child(nodes[o.id])
		if (o.type == "panel" or o.type == "text") and o.faceUser:
			face_user.append(nodes[o.id])
	return root


## Rebuild text after the visitor changes the text size.
func set_text_scale(scale: float) -> void:
	text_scale = scale
	pickables = pickables.filter(func(p): return not ["text", "panel", "button"].has(p.get("type", "")))
	for id in nodes:
		var o: Dictionary = nodes[id].get_meta("object")
		if ["text", "panel", "button"].has(o.type):
			for child in nodes[id].get_children():
				if child is VisualInstance3D:
					child.free()
			_fill(nodes[id], o)


## Repeated scenery that nothing interacts with is drawn with GPU instancing.
func _build_instances() -> Dictionary:
	var used := {}
	for r in doc.interactions:
		if r.when.sourceId:
			used[r.when.sourceId] = true
		for a in r.then:
			if a.has("targetId"):
				used[a.targetId] = true
	var groups := {}
	for o in scene.objects:
		if o.type == "model" and o.visible and not o.parentId and not o.grabbable and not used.has(o.id) and not _parents.has(o.id):
			groups.get_or_add([o.assetId, o.tint, o.castShadow], []).append(o)
	var done := {}
	for key in groups:
		var list: Array = groups[key]
		if list.size() < INSTANCE_THRESHOLD:
			continue
		var source := _model(list[0])
		if source == null:
			continue
		for mesh_node in source.find_children("*", "MeshInstance3D", true, false):
			var local := _relative(source, mesh_node)
			var multi := MultiMesh.new()
			multi.transform_format = MultiMesh.TRANSFORM_3D
			multi.mesh = mesh_node.mesh.duplicate()
			for i in multi.mesh.get_surface_count():
				multi.mesh.surface_set_material(i, mesh_node.get_active_material(i))
			multi.instance_count = list.size()
			for i in list.size():
				multi.set_instance_transform(i, PxrGeometry.transform_of(list[i]) * local)
			var node := MultiMeshInstance3D.new()
			node.multimesh = multi
			node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if key[2] else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			root.add_child(node)
		source.free()
		for o in list:
			done[o.id] = true
	return done


func _relative(top: Node3D, node: Node3D) -> Transform3D:
	var t := Transform3D.IDENTITY
	var n: Node = node
	while n != top and n is Node3D:
		t = n.transform * t
		n = n.get_parent()
	return top.transform * t


func _environment(e: Dictionary) -> WorldEnvironment:
	var env := Environment.new()
	var sky := ProceduralSkyMaterial.new()
	sky.sky_top_color = Color(e.skyTop)
	sky.sky_horizon_color = Color(e.skyBottom)
	sky.ground_horizon_color = Color(e.skyBottom)
	sky.ground_bottom_color = Color(e.skyBottom)
	sky.sun_angle_max = 0.0
	env.sky = Sky.new()
	env.sky.sky_material = sky
	env.sky.radiance_size = Sky.RADIANCE_SIZE_32
	env.background_mode = Environment.BG_SKY
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(e.ambientColor)
	env.ambient_light_energy = e.ambientIntensity
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_LINEAR
	if e.fog:
		env.fog_enabled = true
		env.fog_light_color = Color(e.fogColor)
		env.fog_density = e.fogDensity
		env.fog_sky_affect = 0.0
	var node := WorldEnvironment.new()
	node.environment = env
	return node


func _sun(e: Dictionary) -> DirectionalLight3D:
	var sun := DirectionalLight3D.new()
	var el := deg_to_rad(e.sunElevation)
	var az := deg_to_rad(e.sunAzimuth)
	var from := Vector3(cos(el) * sin(az), sin(el), cos(el) * cos(az))
	sun.look_at_from_position(from, Vector3.ZERO, Vector3.UP if absf(from.y) < 0.99 else Vector3.FORWARD)
	sun.light_color = Color(e.sunColor)
	sun.light_energy = e.sunIntensity
	sun.visible = e.sunIntensity > 0.0
	sun.shadow_enabled = e.sunShadows
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.directional_shadow_max_distance = 25.0
	return sun


func _texture(asset_id) -> Texture2D:
	if not asset_id or not _assets.has(asset_id):
		return null
	return load(asset_path(_assets[asset_id])) as Texture2D


func _flat(color: Color, unshaded := false) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = 0.9
	if unshaded:
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	return m


func _material(d: Dictionary) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(Color(d.color), d.opacity)
	m.metallic = d.metalness
	m.roughness = d.roughness
	if d.opacity < 1.0:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	if d.emissiveIntensity > 0.0:
		m.emission_enabled = true
		m.emission = Color(d.emissive)
		m.emission_energy_multiplier = d.emissiveIntensity
	var tex := _texture(d.textureAssetId)
	if tex:
		m.albedo_texture = tex
		m.uv1_scale = Vector3(d.textureRepeat[0], d.textureRepeat[1], 1)
	return m


func _mesh(parent: Node3D, mesh: Mesh, material: Material, at := Vector3.ZERO, shadow := false) -> MeshInstance3D:
	var node := MeshInstance3D.new()
	node.mesh = mesh
	node.material_override = material
	node.position = at
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(node)
	return node


func _pick(n: Node3D, o: Dictionary) -> void:
	pickables.append({"id": o.id, "node": n, "box": PxrGeometry.local_bounds(doc, o, text_scale), "type": o.type})


func _model(o: Dictionary) -> Node3D:
	if not _assets.has(o.assetId):
		return null
	var packed := load(asset_path(_assets[o.assetId])) as PackedScene
	if packed == null:
		push_error("Could not load model %s" % o.assetId)
		return null
	var node: Node3D = packed.instantiate()
	var tint := Color(o.tint)
	for m in node.find_children("*", "MeshInstance3D", true, false):
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if o.castShadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if tint != Color.WHITE:
			for i in m.mesh.get_surface_count():
				var mat := m.get_active_material(i) as BaseMaterial3D
				if mat:
					mat = mat.duplicate()
					# Tints multiply in linear light, as they do in the browser.
					mat.albedo_color = Color((mat.albedo_color.srgb_to_linear() * tint.srgb_to_linear()).linear_to_srgb(), mat.albedo_color.a)
					m.set_surface_override_material(i, mat)
	for player in node.find_children("*", "AnimationPlayer", true, false):
		# Animations that come with a model loop quietly in the background.
		var names: PackedStringArray = player.get_animation_list()
		if names.size() > 0:
			player.get_animation(names[0]).loop_mode = Animation.LOOP_LINEAR
			player.play(names[0])
	return node


func _fill(n: Node3D, o: Dictionary) -> void:
	match o.type:
		"room": _room(n, o)
		"ground":
			_mesh(n, disc(o.radius), _material(o.material))
			_pick(n, o)
		"primitive":
			_mesh(n, primitive(o.shape), _material(o.material), Vector3.ZERO, o.castShadow)
			_pick(n, o)
		"model":
			var node := _model(o)
			if node:
				n.add_child(node)
			_pick(n, o)
		"image":
			var picture := StandardMaterial3D.new()
			picture.albedo_texture = _texture(o.assetId)
			picture.roughness = 0.8
			_mesh(n, quad(Vector2(o.width, o.height)), picture, Vector3(0, 0, 0.021))
			if o.frameColor:
				_mesh(n, box(Vector3(o.width + 0.08, o.height + 0.08, 0.04)), _flat(Color(o.frameColor)))
			else:
				picture.cull_mode = BaseMaterial3D.CULL_DISABLED
			_pick(n, o)
		"text":
			label(n, o.text, o.fontSize * text_scale, Color(o.color), Vector3.ZERO)
			_pick(n, o)
		"panel":
			panel(n, o.title, o.body, o.width, Color(o.background), Color(o.textColor), text_scale)
			_pick(n, o)
		"button":
			button(n, o.label, Color(o.color), Color(o.textColor), text_scale)
			_pick(n, o)
		"light": _light(n, o)


func _room(n: Node3D, o: Dictionary) -> void:
	var w: float = o.size[0]
	var h: float = o.size[1]
	var d: float = o.size[2]
	var wall := _flat(Color(o.wallColor))
	var wall_tex := _texture(o.wallTextureAssetId)
	var floor_mat := _flat(Color(o.floorColor))
	var floor_tex := _texture(o.floorTextureAssetId)
	if floor_tex:
		floor_mat.albedo_texture = floor_tex
		floor_mat.uv1_scale = Vector3(w / 2.0, d / 2.0, 1)
	var t := 0.1
	# [size, position, rotation, material, blocking box]
	var walls := [
		[Vector2(w, h), Vector3(0, h / 2, -d / 2), Vector3.ZERO, AABB(Vector3(-w / 2, 0, -d / 2 - t), Vector3(w, h, t))],
		[Vector2(w, h), Vector3(0, h / 2, d / 2), Vector3(0, PI, 0), AABB(Vector3(-w / 2, 0, d / 2), Vector3(w, h, t))],
		[Vector2(d, h), Vector3(-w / 2, h / 2, 0), Vector3(0, PI / 2, 0), AABB(Vector3(-w / 2 - t, 0, -d / 2), Vector3(t, h, d))],
		[Vector2(d, h), Vector3(w / 2, h / 2, 0), Vector3(0, -PI / 2, 0), AABB(Vector3(w / 2, 0, -d / 2), Vector3(t, h, d))],
	]
	for x in walls:
		var mat := wall
		if wall_tex:
			mat = wall.duplicate()
			mat.albedo_texture = wall_tex
			mat.uv1_scale = Vector3(x[0].x / 2.0, h / 2.0, 1)
		_mesh(n, quad(x[0]), mat, x[1]).rotation = x[2]
		pickables.append({"id": "", "node": n, "box": x[3]})
	_mesh(n, quad(Vector2(w, d)), floor_mat).rotation = Vector3(-PI / 2, 0, 0)
	pickables.append({"id": "", "node": n, "box": AABB(Vector3(-w / 2, -t, -d / 2), Vector3(w, t, d))})
	if o.ceiling:
		_mesh(n, quad(Vector2(w, d)), _flat(Color(o.ceilingColor)), Vector3(0, h, 0)).rotation = Vector3(PI / 2, 0, 0)


func _light(n: Node3D, o: Dictionary) -> void:
	var light: Light3D
	if o.kind == "spot":
		var spot := SpotLight3D.new()
		spot.spot_range = o.range
		spot.spot_angle = o.angle
		spot.spot_attenuation = 2.0
		spot.spot_angle_attenuation = 1.0
		light = spot
	else:
		var omni := OmniLight3D.new()
		omni.omni_range = o.range
		omni.omni_attenuation = 2.0
		light = omni
	light.light_color = Color(o.color)
	light.light_energy = o.intensity
	n.add_child(light)


static func label(parent: Node3D, text: String, size: float, color: Color, at: Vector3, left := false) -> Label3D:
	var l := Label3D.new()
	l.text = text
	l.font_size = 64
	l.outline_size = 0
	l.pixel_size = size / 64.0
	l.modulate = color
	l.position = at
	l.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	l.double_sided = false
	if left:
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
		l.vertical_alignment = VERTICAL_ALIGNMENT_TOP
	parent.add_child(l)
	return l


static func panel(parent: Node3D, title: String, body: String, width: float, background: Color, color: Color, scale: float) -> Dictionary:
	var l := PxrGeometry.panel_layout(title, body, width, scale)
	var m := StandardMaterial3D.new()
	m.albedo_color = background
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var node := MeshInstance3D.new()
	node.mesh = box(Vector3(width, l.height, 0.02))
	node.material_override = m
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(node)
	var x := -width / 2.0 + PxrGeometry.PAD
	if l.title_lines.size():
		label(parent, "\n".join(l.title_lines), l.title_size, color, Vector3(x, l.title_top, 0.013), true)
	if l.lines.size():
		label(parent, "\n".join(l.lines), l.body_size, color, Vector3(x, l.body_top, 0.013), true)
	return l


static func button(parent: Node3D, text: String, color: Color, text_color: Color, scale: float) -> float:
	var w := PxrGeometry.button_width(text, scale)
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = 0.5
	var node := MeshInstance3D.new()
	node.mesh = box(Vector3(w, PxrGeometry.BUTTON_HEIGHT, PxrGeometry.BUTTON_DEPTH))
	node.material_override = m
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(node)
	label(parent, text, PxrGeometry.BUTTON_FONT * scale, text_color, Vector3(0, 0, PxrGeometry.BUTTON_DEPTH / 2.0 + 0.003))
	return w


## Meshes are built here so that texture coordinates match the browser.
static func _surface(faces: Array) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for v in faces:
		st.set_normal(v[1])
		st.set_uv(v[2])
		st.add_vertex(v[0])
	st.index()
	st.generate_tangents()
	return st.commit()


static func _quad_faces(center: Vector3, right: Vector3, up: Vector3) -> Array:
	var normal := right.cross(up).normalized()
	var a := [center - right - up, normal, Vector2(0, 1)]
	var b := [center + right - up, normal, Vector2(1, 1)]
	var c := [center + right + up, normal, Vector2(1, 0)]
	var d := [center - right + up, normal, Vector2(0, 0)]
	return [a, c, b, a, d, c] # Godot front faces wind clockwise


static func quad(size: Vector2) -> ArrayMesh:
	return _surface(_quad_faces(Vector3.ZERO, Vector3(size.x / 2, 0, 0), Vector3(0, size.y / 2, 0)))


static func box(size: Vector3) -> ArrayMesh:
	var s := size / 2.0
	var faces := []
	for f in [[Vector3(0, 0, s.z), Vector3(s.x, 0, 0), Vector3(0, s.y, 0)], [Vector3(0, 0, -s.z), Vector3(-s.x, 0, 0), Vector3(0, s.y, 0)], [Vector3(s.x, 0, 0), Vector3(0, 0, -s.z), Vector3(0, s.y, 0)], [Vector3(-s.x, 0, 0), Vector3(0, 0, s.z), Vector3(0, s.y, 0)], [Vector3(0, s.y, 0), Vector3(s.x, 0, 0), Vector3(0, 0, -s.z)], [Vector3(0, -s.y, 0), Vector3(s.x, 0, 0), Vector3(0, 0, s.z)]]:
		faces.append_array(_quad_faces(f[0], f[1], f[2]))
	return _surface(faces)


static func disc(radius: float, segments := 96) -> ArrayMesh:
	var faces := []
	var point := func(i: int) -> Array:
		var a := TAU * i / segments
		return [Vector3(cos(a) * radius, 0, sin(a) * radius), Vector3.UP, Vector2(0.5 + cos(a) / 2.0, 0.5 + sin(a) / 2.0)]
	for i in segments:
		faces.append_array([[Vector3.ZERO, Vector3.UP, Vector2(0.5, 0.5)], point.call(i), point.call(i + 1)])
	return _surface(faces)


static func primitive(shape: String) -> Mesh:
	match shape:
		"box": return box(Vector3.ONE)
		"plane": return quad(Vector2.ONE)
		"sphere":
			var sphere := SphereMesh.new()
			sphere.radius = 0.5
			sphere.height = 1.0
			sphere.radial_segments = 32
			sphere.rings = 15
			return sphere
		"torus": return _torus()
		"cone": return _tube(0.0)
	return _tube(0.5)


static func _tube(top: float, segments := 32) -> ArrayMesh:
	var faces := []
	var slope := 0.5 - top
	for i in segments:
		var ring := []
		for k in [i, i + 1]:
			var a: float = TAU * k / segments
			var dir := Vector3(sin(a), 0, cos(a))
			var normal := Vector3(dir.x, slope, dir.z).normalized()
			ring.append([[dir * 0.5 - Vector3(0, 0.5, 0), normal, Vector2(float(k) / segments, 1)], [dir * top + Vector3(0, 0.5, 0), normal, Vector2(float(k) / segments, 0)], dir])
		faces.append_array([ring[0][0], ring[1][1], ring[1][0], ring[0][0], ring[0][1], ring[1][1]])
		var cap := func(y: float, r: float, dir: Vector3) -> Array:
			return [dir * r + Vector3(0, y, 0), Vector3(0, signf(y), 0), Vector2(0.5 + dir.x / 2, 0.5 + dir.z / 2)]
		faces.append_array([cap.call(-0.5, 0.0, Vector3.ZERO), cap.call(-0.5, 0.5, ring[0][2]), cap.call(-0.5, 0.5, ring[1][2])])
		if top > 0.0:
			faces.append_array([cap.call(0.5, 0.0, Vector3.ZERO), cap.call(0.5, top, ring[1][2]), cap.call(0.5, top, ring[0][2])])
	return _surface(faces)


static func _torus(segments := 48, sides := 16) -> ArrayMesh:
	var point := func(i: int, j: int) -> Array:
		var u := TAU * i / segments
		var v := TAU * j / sides
		var centre := Vector3(cos(u), sin(u), 0) * PxrGeometry.TORUS_MAJOR
		var normal := Vector3(cos(v) * cos(u), cos(v) * sin(u), sin(v))
		return [centre + normal * PxrGeometry.TORUS_MINOR, normal, Vector2(float(i) / segments, float(j) / sides)]
	var faces := []
	for i in segments:
		for j in sides:
			var a: Array = point.call(i, j)
			var b: Array = point.call(i + 1, j)
			var c: Array = point.call(i + 1, j + 1)
			var d: Array = point.call(i, j + 1)
			faces.append_array([a, c, b, a, d, c])
	return _surface(faces)
