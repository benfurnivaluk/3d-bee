class_name PxrGeometry
extends RefCounted
## Native port of packages/schema/src/geometry.ts, checked by shared fixtures.

const TORUS_MAJOR := 0.35
const TORUS_MINOR := 0.15
const BUTTON_HEIGHT := 0.16
const BUTTON_DEPTH := 0.06
const BUTTON_FONT := 0.055
const LINE_HEIGHT := 1.36
const PAD := 0.06
const BODY_RADIUS := 0.2


static func vec(a: Array) -> Vector3:
	return Vector3(a[0], a[1], a[2])


static func transform_of(o: Dictionary) -> Transform3D:
	var r := vec(o.rotation) * (PI / 180.0)
	return Transform3D(Basis.from_euler(r, EULER_ORDER_YXZ).scaled_local(vec(o.scale)), vec(o.position))


static func world_transform(scene: Dictionary, o: Dictionary) -> Transform3D:
	var t := transform_of(o)
	var seen := {o.id: true}
	var parent = o.parentId
	while parent and not seen.has(parent):
		seen[parent] = true
		var hit := {}
		for x in scene.objects:
			if x.id == parent:
				hit = x
				break
		if hit.is_empty():
			break
		t = transform_of(hit) * t
		parent = hit.parentId
	return t


static func button_width(label: String, text_scale: float) -> float:
	return maxf(0.36, label.length() * BUTTON_FONT * text_scale * 0.55 + 0.12)


static func wrap_text(text: String, width: float, font_size: float) -> PackedStringArray:
	var limit := maxi(4, floori(width / (font_size * 0.53)))
	var lines := PackedStringArray()
	for paragraph in text.split("\n"):
		var line := ""
		for part in paragraph.split(" "):
			var word: String = part
			while word.length() > limit:
				if line != "":
					lines.append(line)
					line = ""
				lines.append(word.substr(0, limit))
				word = word.substr(limit)
			if line != "" and line.length() + 1 + word.length() > limit:
				lines.append(line)
				line = word
			else:
				line = line + " " + word if line != "" else word
		lines.append(line)
	return lines


static func panel_layout(title: String, body: String, width: float, text_scale: float) -> Dictionary:
	var title_size := 0.06 * text_scale
	var body_size := 0.038 * text_scale
	var inner := width - PAD * 2.0
	var title_lines := wrap_text(title, inner, title_size) if title != "" else PackedStringArray()
	var lines := wrap_text(body, inner, body_size) if body != "" else PackedStringArray()
	var title_height := title_lines.size() * title_size * LINE_HEIGHT
	var body_height := lines.size() * body_size * LINE_HEIGHT
	var gap := 0.03 if title_lines.size() and lines.size() else 0.0
	var height := PAD * 2.0 + title_height + gap + body_height
	return {"lines": lines, "title_lines": title_lines, "width": width, "height": height, "title_size": title_size, "body_size": body_size, "title_top": height / 2.0 - PAD, "body_top": height / 2.0 - PAD - title_height - gap}


## Panels that face the visitor grow with distance, so text stays readable.
static func panel_distance_scale(distance: float) -> float:
	return clampf(distance / 2.2, 1.0, 1.7)


static func _centred(x: float, y: float, z: float, cy := 0.0) -> AABB:
	return AABB(Vector3(-x / 2.0, cy - y / 2.0, -z / 2.0), Vector3(x, y, z))


## Returns null for objects without a body of their own.
static func local_bounds(doc: Dictionary, o: Dictionary, text_scale := 1.0) -> Variant:
	match o.type:
		"room": return _centred(o.size[0], o.size[1], o.size[2], o.size[1] / 2.0)
		"ground": return AABB(Vector3(-o.radius, -0.02, -o.radius), Vector3(o.radius * 2, 0.02, o.radius * 2))
		"primitive":
			if o.shape == "plane": return _centred(1, 1, 0.01)
			if o.shape == "torus": return _centred(1, 1, TORUS_MINOR * 2.0)
			return _centred(1, 1, 1)
		"model":
			for a in doc.assets:
				if a.id == o.assetId and a.stats.has("boundsSize"):
					var size := vec(a.stats.boundsSize)
					return AABB(vec(a.stats.boundsCenter) - size / 2.0, size)
			return _centred(0.5, 0.5, 0.5, 0.25)
		"image": return _centred(o.width, o.height, 0.04)
		"text": return _centred(maxf(0.05, o.text.length() * o.fontSize * text_scale * 0.53), o.fontSize * text_scale * LINE_HEIGHT, 0.02)
		"panel":
			var l := panel_layout(o.title, o.body, o.width, text_scale)
			return _centred(l.width, l.height, 0.03)
		"button": return _centred(button_width(o.label, text_scale), BUTTON_HEIGHT, BUTTON_DEPTH)
	return null


static func is_descendant(scene: Dictionary, o: Dictionary, root: String) -> bool:
	var seen := {}
	var current := o
	while not seen.has(current.id):
		if current.id == root:
			return true
		seen[current.id] = true
		var next := {}
		for x in scene.objects:
			if x.id == current.parentId:
				next = x
		if next.is_empty():
			return false
		current = next
	return false


static func solid_boxes(doc: Dictionary, scene: Dictionary, exclude := "") -> Array[AABB]:
	var out: Array[AABB] = []
	for o in scene.objects:
		if o.collision != "solid" or o.type == "room" or o.type == "ground":
			continue
		if exclude != "" and is_descendant(scene, o, exclude):
			continue
		var b = local_bounds(doc, o)
		if b != null:
			out.append(world_transform(scene, o) * (b as AABB))
	return out


static func is_walkable(scene: Dictionary, x: float, z: float) -> bool:
	for a in scene.walkAreas:
		if absf(x - a.center[0]) <= a.size[0] / 2.0 + 1e-6 and absf(z - a.center[2]) <= a.size[1] / 2.0 + 1e-6:
			return true
	return false


static func can_stand(scene: Dictionary, solids: Array[AABB], x: float, z: float) -> bool:
	if not is_walkable(scene, x, z):
		return false
	for b in solids:
		if b.position.y < 1.7 and b.end.y > 0.25 and x > b.position.x - BODY_RADIUS and x < b.end.x + BODY_RADIUS and z > b.position.z - BODY_RADIUS and z < b.end.z + BODY_RADIUS:
			return false
	return true


static func support_height(solids: Array[AABB], x: float, y: float, z: float) -> float:
	var h := 0.0
	for b in solids:
		if x >= b.position.x and x <= b.end.x and z >= b.position.z and z <= b.end.z and b.end.y <= y + 0.05:
			h = maxf(h, b.end.y)
	return h


static func animation_pose(name: String, t: float, seconds: float) -> Dictionary:
	var pose := {"x": 0.0, "y": 0.0, "yaw": 0.0, "scale": 1.0}
	if t <= 0.0 or t >= 1.0:
		return pose
	var cycles := maxf(1.0, floorf(seconds / 2.0 + 0.5))
	match name:
		"spin": pose.yaw = 360.0 * cycles * (t if cycles > 2.0 else t * t * (3.0 - 2.0 * t))
		"bounce": pose.y = absf(sin(PI * t * cycles * 2.0)) * 0.15 * (1.0 - t)
		"pulse": pose.scale = 1.0 + 0.12 * pow(sin(PI * t * cycles), 2)
		"float": pose.y = 0.12 * pow(sin(PI * t * cycles), 2)
		"shake": pose.x = 0.02 * sin(TAU * t * maxf(1.0, floorf(seconds * 6.0 + 0.5))) * (1.0 - t)
	return pose
