let landmarker = null;
let initialization = null;
async function prepare() {
    if (initialization) return initialization;
    initialization = (async () => {
        let vision;
        for (const host of [new URL('vision/', self.location.href).href, 'https://cdn.jsdelivr.net/npm/']) {
            try {
                vision = await import(host.includes('/assets/vision/') ? host + 'vision_bundle.mjs' : host + '@mediapipe/tasks-vision@0.10.3/vision_bundle.mjs');
                break;
            } catch (error) {}
        }
        if (!vision) throw new Error('手势程序下载失败');
        const response = await fetch(new URL('hand_landmarker.task', self.location.href));
        if (!response.ok) throw new Error('手势模型下载失败');
        const modelAssetBuffer = new Uint8Array(await response.arrayBuffer());
        for (const host of [new URL('vision/wasm', self.location.href).href, 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm']) {
            try {
                const fileset = await vision.FilesetResolver.forVisionTasks(host);
                landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
                    baseOptions: { modelAssetBuffer, delegate: 'CPU' },
                    runningMode: 'VIDEO', numHands: 1
                });
                break;
            } catch (error) {}
        }
        if (!landmarker) throw new Error('手机手势引擎启动失败');
        self.postMessage({ type: 'ready' });
    })();
    return initialization;
}
self.onmessage = async ({ data }) => {
    if (data.type === 'prepare') {
        try { await prepare(); }
        catch (error) { initialization = null; self.postMessage({ type: 'error', message: error.message }); }
    } else if (data.type === 'frame') {
        try {
            const result = landmarker.detectForVideo(data.image, data.timestamp);
            self.postMessage({ type: 'result', landmarks: result.landmarks });
        } catch (error) {
            self.postMessage({ type: 'error', message: '手势识别异常，请重试' });
        } finally { data.image.close(); }
    }
};