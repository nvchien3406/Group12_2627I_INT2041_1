import asyncio
from Backend.service import CameraService
from Backend.camera.runtime import CameraRuntime


def test_slow_subscriber_has_bounded_queue_and_current_events():
    async def scenario():
        runtime = CameraRuntime()
        service = CameraService(runtime)
        service.session_id = 'one'
        queue, unsubscribe = service.subscribe_gestures(asyncio.get_running_loop())
        for i in range(20):
            runtime._dispatch_event({'type': 'SCROLL', 'sequence': i})
        await asyncio.sleep(0)
        assert queue.qsize() == 4
        events = [queue.get_nowait()[0]['sequence'] for _ in range(4)]
        assert events == [16, 17, 18, 19]
        unsubscribe()
    asyncio.run(scenario())


def test_queued_callback_cannot_deliver_after_session_change_or_unsubscribe():
    async def scenario():
        runtime = CameraRuntime()
        service = CameraService(runtime)
        service.session_id = 'one'
        queue, unsubscribe = service.subscribe_gestures(asyncio.get_running_loop())
        runtime._dispatch_event({'type': 'SCROLL'})
        service.session_id = 'two'
        await asyncio.sleep(0)
        assert queue.empty()
        unsubscribe()
        queue, unsubscribe = service.subscribe_gestures(asyncio.get_running_loop())
        runtime._dispatch_event({'type': 'SCROLL'})
        unsubscribe()
        await asyncio.sleep(0)
        assert queue.empty()
    asyncio.run(scenario())
