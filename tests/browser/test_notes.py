"""Real Edge + PDF.js, with synthetic webcam input (no physical camera)."""
import socket
import tempfile
from pathlib import Path
import threading
import time
import numpy as np
import pytest
import uvicorn

playwright = pytest.importorskip('playwright.sync_api')
from Backend.main import create_app
from Backend.service import CameraService
from Backend.camera.runtime import CameraRuntime
from tests.backend.helpers import FakeSource
from tests.ai.test_note_engine import note_hand
from tests.backend.test_note_mode import detected


class ControlledDetector:
    hands = []
    def __init__(self, num_hands): pass
    def detect(self, frame, timestamp_ms): return type(self).hands
    def close(self): pass


@pytest.fixture
def ui():
    ControlledDetector.hands = []
    runtime = CameraRuntime(FakeSource, ControlledDetector)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(create_app(CameraService(runtime)), host='127.0.0.1', port=port, log_level='error'))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 5
    while not server.started and time.monotonic() < deadline: time.sleep(.02)
    assert server.started
    try:
        with playwright.sync_playwright() as p:
            browser = p.chromium.launch(channel='msedge', headless=True)
            context = browser.new_context(viewport={'width': 1440, 'height': 1100}, device_scale_factor=2)
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(f'http://127.0.0.1:{port}')
            page.wait_for_function("document.querySelector('#serverStatus').classList.contains('ready')")
            data = page.evaluate("""async () => {
                const {PDFDocument, degrees} = await import('/static/vendor/pdf-lib/pdf-lib.esm.min.js');
                const doc = await PDFDocument.create();
                const one = doc.addPage([600, 900]); one.drawText('Original text page 1', {x: 50, y: 800});
                const two = doc.addPage([600, 900]); two.setRotation(degrees(90)); two.setCropBox(40, 50, 520, 780);
                two.drawText('Original text page 2', {x: 50, y: 800});
                return Array.from(await doc.save());
            }""")
            pdf = {'name': 'notes-test.pdf', 'mimeType': 'application/pdf', 'buffer': bytes(data)}
            page.locator('#pdfInput').set_input_files(pdf)
            page.wait_for_function("document.querySelector('#pageCounter').textContent === '1 / 2'")
            yield page, runtime, pdf, errors
            context.close(); browser.close()
    finally:
        server.should_exit = True
        thread.join(timeout=10)


def page_layer(page, number):
    return page.locator(f'[data-page="{number}"] .note-layer')


def navigate_page(page, button, number):
    # The displayed counter changes before the smooth scroll has finished.
    page.evaluate("""() => {
        const stage = document.querySelector('#pdfStage');
        window.pageScrollDone = false;
        stage.addEventListener('scrollend', () => { window.pageScrollDone = true; }, {once: true});
    }""")
    page.locator(button).click()
    page.wait_for_function(f"document.querySelector('#pageCounter').textContent === '{number} / 2'")
    page.wait_for_function("window.pageScrollDone", timeout=5000)


def ink_pixels(page, number=1):
    return page_layer(page, number).evaluate("""c => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let count = 0; for (let i=3;i<d.length;i+=4) if (d[i]) count++;
        return count;
    }""")


def stored(page):
    return page.evaluate("""() => {
        const key = Object.keys(localStorage).find(k => k.startsWith('gesture-notes-v1:'));
        return key ? JSON.parse(localStorage.getItem(key)).pages : {};
    }""")


def draw_mouse(page, number=1):
    layer = page_layer(page, number)
    layer.hover(position={"x": 120, "y": 140})
    rect = layer.bounding_box()
    x, y = rect['x'] + 120, rect['y'] + 140
    page.mouse.move(x, y); page.mouse.down()
    page.mouse.move(x + 110, y + 35, steps=12); page.mouse.up()
    page.wait_for_timeout(400)


def test_notes_mouse_zoom_pages_persistence_erase_undo_export(ui):
    page, _, pdf, errors = ui
    page.locator('#noteModeButton').click()
    page.locator('#notePen').click()
    draw_mouse(page)
    first = stored(page)['1'][0]
    assert len(first['points']) >= 2 and ink_pixels(page) > 0
    assert page.locator('#noteUndo').is_enabled()
    page.screenshot(path=str(Path(tempfile.gettempdir()) / 'gesture-note-preview.png'), full_page=True)
    page.locator('#zoomIn').click(); page.wait_for_timeout(400)
    assert stored(page)['1'][0] == first and ink_pixels(page) > 0
    navigate_page(page, '#nextPage', 2)
    assert ink_pixels(page, 2) == 0
    draw_mouse(page, 2)
    assert len(stored(page)['2']) == 1
    navigate_page(page, '#previousPage', 1)
    assert ink_pixels(page) > 0
    page.locator('#noteUndo').click(); page.wait_for_timeout(400)
    assert ink_pixels(page) == 0
    draw_mouse(page)
    before_erase = stored(page)['1'][0]
    page.locator('#noteEraser').click()
    rect = page_layer(page, 1).bounding_box()
    page.mouse.click(rect['x'] + 120, rect['y'] + 140); page.wait_for_timeout(400)
    assert ink_pixels(page) == 0
    page.locator('#noteUndo').click(); page.wait_for_timeout(400)
    assert stored(page)['1'][0] == before_erase and ink_pixels(page) > 0
    with page.expect_download() as info: page.locator('#noteExport').click()
    download = info.value
    assert download.suggested_filename == 'notes-test_noted.pdf'
    with open(download.path(), 'rb') as file: exported = file.read()
    assert exported.startswith(b'%PDF-')
    result = page.evaluate("""async ({bytes, notes}) => {
        const pdfjs = await import('/static/vendor/pdfjs/build/pdf.mjs');
        const doc = await pdfjs.getDocument({data: new Uint8Array(bytes)}).promise;
        const result = [];
        for (let n=1;n<=2;n++) {
            const page = await doc.getPage(n), ops = await page.getOperatorList();
            const viewport = page.getViewport({scale: 1});
            const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
            const ctx = canvas.getContext('2d'); await page.render({canvasContext: ctx, viewport}).promise;
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            const actual = [Infinity, Infinity, -Infinity, -Infinity];
            for (let i=0;i<pixels.length;i+=4) if (pixels[i]>150 && pixels[i+1]<130 && pixels[i+2]<130) {
                const x = (i/4)%canvas.width, y = Math.floor(i/4/canvas.width);
                actual[0]=Math.min(actual[0],x); actual[1]=Math.min(actual[1],y);
                actual[2]=Math.max(actual[2],x); actual[3]=Math.max(actual[3],y);
            }
            const points = notes[n].flatMap(s => s.points.map(p => viewport.convertToViewportPoint(...p)));
            const expected = [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),
                Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
            result.push({text: (await page.getTextContent()).items.map(i => i.str).join(' '),
                operators: ops.fnArray.length, alignment: actual.every((v,i) => Math.abs(v-expected[i])<4)});
        }
        await doc.destroy(); return result;
    }""", {"bytes": list(exported), "notes": stored(page)})
    assert 'Original text page 1' in result[0]['text']
    assert 'Original text page 2' in result[1]['text']
    assert all(p['operators'] > 15 and p['alignment'] for p in result), result
    page.reload(); page.locator('#pdfInput').set_input_files(pdf)
    page.wait_for_function("document.querySelector('#pageCounter').textContent === '1 / 2'")
    assert ink_pixels(page) > 0 and stored(page)['1'][0] == before_erase
    assert not errors


@pytest.mark.parametrize("tool", ["notePen", "noteHighlight"])
def test_live_hand_cursor_pinch_loss_mode_and_page_isolation(ui, tool):
    page, runtime, _, errors = ui
    page.locator('#noteModeButton').click()
    page.locator('#' + tool).click()
    ControlledDetector.hands = detected(note_hand())
    page.locator('#cameraButton').click()
    page.wait_for_function("document.querySelector('#cameraBadge').textContent.includes('chạy')")
    page.locator('.note-cursor').wait_for(state='visible')
    assert runtime.snapshot()['interaction_mode'] == 'note' and ink_pixels(page) == 0
    ControlledDetector.hands = detected(note_hand(True)); page.wait_for_timeout(120)
    for x in np.linspace(.50, .62, 22):
        ControlledDetector.hands = detected(note_hand(True, x=float(x))); page.wait_for_timeout(100)
    assert "drawing" in page.locator(".note-cursor").get_attribute("class").split()
    ControlledDetector.hands = detected(note_hand(x=.58)); page.wait_for_timeout(400)
    assert len(stored(page)['1']) == 1 and ink_pixels(page) > 0
    ControlledDetector.hands = []
    page.locator('.note-cursor').wait_for(state='hidden')
    ControlledDetector.hands = detected(note_hand(True, x=.35)); page.wait_for_timeout(400)
    assert len(stored(page)['1']) == 1
    ControlledDetector.hands = detected(note_hand(x=.35)); page.wait_for_timeout(80)
    ControlledDetector.hands = detected(note_hand(True, x=.35)); page.wait_for_timeout(120)
    page.locator('#nextPage').click()
    page.wait_for_function("document.querySelector('#pageCounter').textContent === '2 / 2'")
    page.wait_for_timeout(350)
    assert ink_pixels(page, 2) == 0
    page.locator('#readModeButton').click(); page.wait_for_timeout(150)
    assert runtime.snapshot()['interaction_mode'] == 'read' and page.locator('.note-cursor').is_hidden()
    page.locator('#cameraButton').click()
    assert not errors


def test_note_protocol_rejects_stale_context_duplicates_and_read_actions(ui):
    page, _, _, errors = ui
    result = page.evaluate("""async () => {
        const {CameraClient} = await import('/static/camera_client.js');
        const originalFetch = window.fetch, originalWS = window.WebSocket;
        const notes = [], scrolls = [], gestures = [];
        window.fetch = async (_, options) => ({ok:true,json:async()=>({control_context:JSON.parse(options.body).context})});
        window.WebSocket = class {close() {}};
        const client = new CameraClient(()=>{},()=>{},e=>gestures.push(e),e=>scrolls.push(e),null,e=>notes.push(e));
        try {
            client.sessionId = 's'; client.connectWebSocket('s',0);
            const send = data => client.ws.onmessage({data:JSON.stringify(data)});
            await client.setInteraction('note','page-1');
            send({type:'NOTE',context:'page-1',sequence:1,state:'hover',x:.5,y:.5});
            send({type:'NOTE',context:'page-1',sequence:2,state:'draw',stroke_id:1,x:.6,y:.5});
            send({type:'SCROLL',context:'page-1',sequence:1,scroll_delta:99});
            send({type:'GESTURE',context:'page-1',sequence:1,gesture:'SWIPE_RIGHT'});
            await client.setInteraction('note','page-2');
            send({type:'NOTE',context:'page-1',sequence:3,state:'draw',stroke_id:1,x:.6,y:.5});
            send({type:'NOTE',context:'page-2',sequence:4,state:'hover',x:.5,y:.5});
            send({type:'NOTE',context:'page-2',sequence:4,state:'hover',x:.5,y:.5});
            const isolated = notes.length===3 && gestures.length===0 && scrolls.length===0;
            await client.setInteraction('read','read');
            send({type:'SCROLL',context:'read',sequence:2,scroll_delta:10});
            return isolated && scrolls.length===1;
        } finally {client.disconnectSocket(); window.fetch=originalFetch; window.WebSocket=originalWS;}
    }""")
    assert result and not errors


def test_annotation_store_document_isolation_and_storage_failure(ui):
    page, _, _, errors = ui
    result = page.evaluate("""async () => {
        const {AnnotationStore, strokeHit} = await import('/static/annotation_store.js');
        const warnings=[];
        const store = new AnnotationStore(()=>{},m=>warnings.push(m));
        const stroke = {color:'#e53935',width:2,points:[[10,20],[30,40]]};
        store.load('test-a',2); store.add(1,stroke); store.save();
        store.load('test-b',2); const separate = !store.hasNotes;
        store.load('test-a',2); const restored = store.get(1).length===1;
        const original = Storage.prototype.setItem;
        try {Storage.prototype.setItem=()=>{throw new Error('quota')};store.save();}
        finally {Storage.prototype.setItem=original;}
        const preserved = store.get(1).length===1 && warnings.length===1;
        return separate && restored && preserved && strokeHit(stroke,[20,30],1) && !strokeHit(stroke,[100,100],1);
    }""")
    assert result and not errors
