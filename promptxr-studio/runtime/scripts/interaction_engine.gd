class_name InteractionEngine
extends RefCounted
## Native port of packages/schema/src/engine.ts. Keep the two in step:
## tests/selftest.gd checks both against the same fixtures.

const MAX_DEPTH := 16

var doc: Dictionary
var scene_id: String
var objectives := {}
var completed := false
var inspecting := ""
var _visible := {}
var _fired := {}
var _objects := {}


func _init(experience: Dictionary) -> void:
	doc = experience
	scene_id = doc.startSceneId
	for s in doc.scenes:
		for o in s.objects:
			_visible[o.id] = o.visible
			_objects[o.id] = {"object": o, "scene": s.id}


func scene() -> Dictionary:
	for s in doc.scenes:
		if s.id == scene_id:
			return s
	return doc.scenes[0]


func is_shown(id: String) -> bool:
	return _visible.get(id, false)


func object(id: String) -> Dictionary:
	var hit = _objects.get(id)
	return hit.object if hit and hit.scene == scene_id else {}


func start() -> Array:
	var out := []
	_run("scene_started", scene_id, out, 0)
	return out


func resolve_source(event: String, object_id: String) -> String:
	var o := object(object_id)
	var seen := {}
	while not o.is_empty() and not seen.has(o.id):
		seen[o.id] = true
		if _has_rule(event, o.id):
			return o.id
		o = object(o.parentId) if o.parentId else {}
	return ""


func is_interactive(object_id: String) -> bool:
	var o := object(object_id)
	if o.is_empty():
		return false
	if o.type == "button" or o.grabbable or _closes_on_select(object_id):
		return true
	return inspecting != "" or resolve_source("object_selected", object_id) != ""


## The object or its nearest ancestor that can be picked up.
func resolve_grabbable(object_id: String) -> String:
	var o := object(object_id)
	var seen := {}
	while not o.is_empty() and not seen.has(o.id):
		seen[o.id] = true
		if o.grabbable:
			return o.id
		o = object(o.parentId) if o.parentId else {}
	return ""


func dispatch(event: String, object_id: String) -> Array:
	var out := []
	if event == "object_selected" and inspecting != "":
		var target := inspecting
		inspecting = ""
		out.append({"type": "inspect", "targetId": target, "active": false})
		return out
	if event == "object_selected" and _closes_on_select(object_id):
		_set_visible(object_id, false, "panel", out)
		return out
	var source := resolve_source(event, object_id)
	if source != "":
		_run(event, source, out, 0)
	if event == "object_selected":
		var o := object(object_id)
		if not o.is_empty() and o.type == "button":
			var button := resolve_source("button_activated", object_id)
			if button != "":
				_run("button_activated", button, out, 0)
	return out


func _has_rule(event: String, id: String) -> bool:
	for r in doc.interactions:
		if r.enabled and r.when.event == event and r.when.sourceId == id:
			return true
	return false


func _closes_on_select(object_id: String) -> bool:
	var o := object(object_id)
	return not o.is_empty() and o.type == "panel" and not o.visible and is_shown(o.id) and not _has_rule("object_selected", o.id)


func _run(event: String, source_id: String, out: Array, depth: int) -> void:
	if depth > MAX_DEPTH:
		return
	var next_scene := ""
	for rule in doc.interactions:
		if not rule.enabled or rule.when.event != event:
			continue
		if event != "experience_completed" and rule.when.sourceId != source_id:
			continue
		if rule.once and _fired.has(rule.id):
			continue
		_fired[rule.id] = true
		for action in rule.then:
			if action.action == "go_to_scene":
				next_scene = action.sceneId
			else:
				_perform(action, out, depth)
	if next_scene != "" and next_scene != scene_id and doc.scenes.any(func(s): return s.id == next_scene):
		scene_id = next_scene
		inspecting = ""
		out.append({"type": "scene", "sceneId": next_scene})
		_run("scene_started", next_scene, out, depth + 1)


func _set_visible(target: String, shown: bool, type: String, out: Array) -> void:
	if is_shown(target) == shown:
		return
	_visible[target] = shown
	out.append({"type": type, "targetId": target, "visible": shown})


func _perform(a: Dictionary, out: Array, depth: int) -> void:
	match a.action:
		"show_panel": _set_visible(a.targetId, true, "panel", out)
		"hide_panel": _set_visible(a.targetId, false, "panel", out)
		"toggle_panel": _set_visible(a.targetId, not is_shown(a.targetId), "panel", out)
		"set_visible": _set_visible(a.targetId, a.visible, "visible", out)
		"inspect_object":
			inspecting = a.targetId
			out.append({"type": "inspect", "targetId": a.targetId, "active": true})
		"play_sound":
			out.append({"type": "sound", "assetId": a.assetId, "volume": a.volume})
		"play_animation":
			out.append({"type": "animate", "targetId": a.targetId, "animation": a.animation, "seconds": a.seconds})
		"teleport_player":
			out.append({"type": "teleport", "position": a.position, "rotationY": a.rotationY})
		"complete_objective":
			if objectives.has(a.objectiveId) or not doc.objectives.any(func(o): return o.id == a.objectiveId):
				return
			objectives[a.objectiveId] = true
			out.append({"type": "objective", "objectiveId": a.objectiveId})
			_run("objective_completed", a.objectiveId, out, depth + 1)
			var required: Array = doc.objectives.filter(func(o): return o.required)
			if not completed and required.size() > 0 and required.all(func(o): return objectives.has(o.id)):
				completed = true
				out.append({"type": "completed", "message": doc.completionMessage})
				_run("experience_completed", "", out, depth + 1)
