let landmarker = null;
let initialization = null;
let downloaded = [0, 0];
const expected = [5796145, 2667209];
let lastProgress = 0;
function stage(message) { self.postMessage({ type: 'stage', message }); }
async function download(url, slot) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
        let cache;
        try { cache = await caches.open('tree-hands-v1'); } catch (error) {}
        let response = await cache?.match(url);
        if (!response) {
            response = await fetch(url, { signal: controller.signal });
            if (!response.ok) throw new Error('下载失败 HTTP ' + response.status);
            if (cache) cache.put(url, response.clone()).catch(() => {});
        }
        const reader = response.body.getReader();
        const chunks = [];
        let length = 0;
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            length += value.length;
            downloaded[slot] = length;
            if (performance.now() - lastProgress > 250) {
                lastProgress = performance.now();
                stage('下载手势资源 ' + Math.min(99, Math.round(100 * (downloaded[0] + downloaded[1]) / (expected[0] + expected[1]))) + '%');
            }
        }
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        return bytes;
    } finally { clearTimeout(timer); }
}
async function unpack(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function prepare() {
    if (initialization) return initialization;
    initialization = (async () => {
        stage('准备手势程序');
        const modelJob = download(new URL('hand_landmarker.task.gz', self.location.href).href, 0);
        modelJob.catch(() => {});
        const vision = await import(new URL('vision/vision_bundle.mjs', self.location.href).href);
        const fileset = await vision.FilesetResolver.forVisionTasks(new URL('vision/wasm', self.location.href).href);
        const [modelCompressed, engineCompressed] = await Promise.all([
            modelJob, download(fileset.wasmBinaryPath + '.gz', 1)
        ]);
        stage('解压手势资源');
        const [modelAssetBuffer, wasmBinary] = await Promise.all([unpack(modelCompressed), unpack(engineCompressed)]);
        const binaryUrl = URL.createObjectURL(new Blob([wasmBinary], { type: 'application/wasm' }));
        stage('启动识别引擎');
        try {
            landmarker = await vision.HandLandmarker.createFromOptions({ ...fileset, wasmBinaryPath: binaryUrl }, {
                baseOptions: { modelAssetBuffer, delegate: 'CPU' },
                runningMode: 'VIDEO', numHands: 1
            });
        } finally { URL.revokeObjectURL(binaryUrl); }
        self.postMessage({ type: 'ready' });
    })();
    return initialization;
}
self.onmessage = async ({ data }) => {
    if (data.type === 'prepare') {
        try { await prepare(); }
        catch (error) {
            initialization = null;
            self.postMessage({ type: 'error', message: error.name === 'AbortError' ? '手势资源下载超时' : error.message });
        }
    } else if (data.type === 'frame') {
        try {
            const result = landmarker.detectForVideo(data.image, data.timestamp);
            self.postMessage({ type: 'result', landmarks: result.landmarks });
        } catch (error) { self.postMessage({ type: 'error', message: '手势识别异常：' + error.message }); }
        finally { data.image.close(); }
    }
};
