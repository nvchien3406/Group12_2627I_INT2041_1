import numpy as np
import pytest
from AI.note_engine import NoteEngine
from tests.ai.helpers import create_dummy_hand


def note_hand(pinched=False, x=.5, y=.6, ratio=None):
    hand = create_dummy_hand(x, y)
    if pinched or ratio is not None:
        hand[4] = hand[8] + [(.10 if ratio is None else ratio) * .15, 0, 0]
    return hand


def test_hover_pinch_release_and_distinct_stroke_ids():
    engine = NoteEngine()
    assert engine.update(note_hand(), 0)['state'] == 'hover'
    assert engine.update(note_hand(True), .03)['state'] == 'hover'
    sample = engine.update(note_hand(True), .08)
    assert sample['state'] == 'draw'
    first = sample['stroke_id']
    assert engine.update(note_hand(True, x=.52), .11)['state'] == 'draw'
    assert engine.update(note_hand(), .14)['state'] == 'hover'
    engine.update(note_hand(True), .17)
    assert engine.update(note_hand(True), .22)['stroke_id'] > first


def test_entry_tracking_loss_and_stall_require_release_before_writing():
    engine = NoteEngine()
    for t in (0, .05, .1):
        assert engine.update(note_hand(True), t)['state'] == 'hover'
    engine.update(note_hand(), .13)
    engine.update(note_hand(True), .16)
    assert engine.update(note_hand(True), .21)['state'] == 'draw'
    assert engine.update(None, .24)['state'] == 'lost'
    assert engine.update(note_hand(True), .27)['state'] == 'hover'
    engine.update(note_hand(), .3)
    engine.update(note_hand(True), .33)
    assert engine.update(note_hand(True), .38)['state'] == 'draw'
    assert engine.update(note_hand(True), 1)['state'] == 'hover'


def test_pinch_hysteresis_and_distance_normalization():
    for scale in (.6, 1, 1.5):
        engine = NoteEngine()
        def hand(ratio):
            coords = note_hand(ratio=ratio)
            return (coords - [.5, .5, 0]) * scale + [.5, .5, 0]
        engine.update(hand(.7), 0)
        engine.update(hand(.2), .03)
        assert engine.update(hand(.2), .08)['state'] == 'draw'
        assert engine.update(hand(.35), .11)['state'] == 'draw'
        assert engine.update(hand(.6), .14)['state'] == 'hover'


@pytest.mark.parametrize('coords', [None, np.full((21, 3), np.nan), np.zeros((3, 3))])
def test_invalid_input_hides_cursor(coords):
    assert NoteEngine().update(coords, 0)['state'] == 'lost'
