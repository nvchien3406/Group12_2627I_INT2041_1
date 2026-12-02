import numpy as np
from fastapi.testclient import TestClient
from Backend.camera.runtime import CameraRuntime
from Backend.main import create_app
from tests.ai.test_note_engine import note_hand
from tests.backend.helpers import make_service, start, wait_state


def detected(coords):
    return [{'index': 0, 'handedness': 'Right', 'handedness_score': .99,
             'landmarks': [dict(zip(('x', 'y', 'z'), map(float, p))) for p in coords]}]


def test_note_mode_suppresses_read_controls_and_resets_on_context_change():
    runtime = CameraRuntime()
    events = []
    runtime.add_gesture_listener(events.append)
    runtime.set_interaction('note', 'page-1', 1)
    frame = np.zeros((480, 480, 3), dtype=np.uint8)
    for t, hand in [(0, note_hand()), (.03, note_hand(True)), (.08, note_hand(True))]:
        runtime._process_input(detected(hand), t, frame)
    assert {e['type'] for e in events} == {'NOTE'}
    assert events[-1]['state'] == 'draw'
    assert events[-1]['context'] == 'page-1'
    runtime.set_interaction('note', 'page-2', 2)
    runtime._process_input(detected(note_hand(True)), .11, frame)
    assert events[-1]['context'] == 'page-2'
    assert events[-1]['state'] == 'hover'
    runtime.set_interaction('read', 'read', 3)
    events.clear()
    runtime._process_input(detected(note_hand()), .14, frame)
    assert all(e['type'] != 'NOTE' for e in events)
    assert not runtime.touchpad_physics.is_in_inertia
    runtime.last_gesture = 'SWIPE_RIGHT'
    runtime.set_interaction('note', 'new-note', 4)
    assert runtime.snapshot()['last_gesture'] is None


def test_mode_api_validation_order_and_session_isolation():
    with TestClient(create_app(make_service())) as client:
        session = start(client)
        wait_state(client, session, 'running')
        url = f'/api/camera/{session}/interaction'
        data = client.post(url, json={'mode': 'note', 'context': 'page-1', 'revision': 2}).json()
        assert data['interaction_mode'] == 'note' and data['control_context'] == 'page-1'
        stale = client.post(url, json={'mode': 'read', 'context': 'old', 'revision': 1}).json()
        assert stale['interaction_mode'] == 'note' and stale['control_revision'] == 2
        assert client.post(url, json={'mode': 'invalid', 'context': 'x', 'revision': 3}).status_code == 422
        assert client.post('/api/camera/old/interaction', json={'mode': 'read', 'context': 'x', 'revision': 3}).status_code == 404
        client.post(f'/api/camera/{session}/stop')
