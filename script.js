const vid = document.getElementById('camera'), cvs = document.getElementById('canvas'), ctx = cvs.getContext('2d');

const steamCvs = document.createElement('canvas');
const steamCtx = steamCvs.getContext('2d');

const trackingCvs = document.createElement('canvas'), trackingCtx = trackingCvs.getContext('2d');
trackingCvs.width = 1920; trackingCvs.height = 1080;

const holistic = new Holistic({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@0.5.1675471629/${file}`

});

holistic.setOptions({
    modelComplexity: 1,
    smoothLandmarks: true,
    refineFaceLandmarks: true,
    minDetectionConfidence: 0.7,
    minTrackingConfidence: 0.6
});

let SHOW_FACEMESH = false;
let SHOW_HANDMESH = false;

let pinchTrail = [];

let latestHands = null, latestFace = null, activeImage = null;
let countdownNum = 0, isCounting = false, flashActive = false;
let debugPinch = false, debugFace = false, debugHand = false;
let pinchFrameCounter = 0;

let faceFrameCounter = 0;
let handFrameCounter = 0;

let activeBrushPoints = [];
let isProcessing = false;

let smoothedMouthDist = 0;

holistic.onResults(res => {
    latestFace = res.faceLandmarks ? [res.faceLandmarks] : null;

    const handsArr = [];
    if (res.leftHandLandmarks) handsArr.push(res.leftHandLandmarks);
    if (res.rightHandLandmarks) handsArr.push(res.rightHandLandmarks);
    latestHands = handsArr.length > 0 ? handsArr : null;

    if (res.image) activeImage = res.image;
});

function triggerPhotoSequence() {
    if (isCounting) return;
    isCounting = true;
    countdownNum = 3;

    let timer = setInterval(() => {
        countdownNum--;
        if (countdownNum <= 0) {
            clearInterval(timer);
            capturePhoto();
        }
    }, 1000);
}

function capturePhoto() {
    flashActive = true;
    setTimeout(() => { flashActive = false; }, 1500);

    const capCvs = document.createElement('canvas');
    capCvs.width = cvs.width; capCvs.height = cvs.height;
    const capCtx = capCvs.getContext('2d');

    capCtx.drawImage(cvs, 0, 0);

    const link = document.createElement('a');
    link.download = `Selfie_${Date.now()}.png`;
    link.href = capCvs.toDataURL();
    link.click();

    isCounting = false;
}

function checkYoGesture(lm) {
    const indexUp = lm[8].y < lm[6].y;
    const middleDown = lm[12].y > lm[10].y;
    const ringDown = lm[16].y > lm[14].y;
    const pinkyUp = lm[20].y < lm[18].y;

    return indexUp && middleDown && ringDown && pinkyUp;
}

function checkClearSnapGesture(lm, handScale) {
    const thumbTip = lm[4], middleTip = lm[12];
    const middleThumbDist = Math.hypot(thumbTip.x - middleTip.x, thumbTip.y - middleTip.y) / handScale;

    const indexUp = lm[8].y < lm[6].y;
    const ringUp = lm[16].y < lm[14].y;
    const pinkyUp = lm[20].y < lm[18].y;

    return (middleThumbDist < 0.15) && indexUp && ringUp && pinkyUp;
}

 // smoothening

 function updatePinchTrail(rawX, rawY) {
    const SMOOTHING = 0.5;

    if (pinchTrail.length === 0) {
        pinchTrail.push({x: rawX, y: rawY});
} else {
    const prev = pinchTrail[pinchTrail.length - 1];
    pinchTrail.push({
        x: prev.x + (rawX - prev.x) * SMOOTHING,
        y: prev.y + (rawY - prev.y ) * SMOOTHING

    });
}

if (pinchTrail.length > 4) pinchTrail.shift();

if (pinchTrail.length < 3 ) {

    const p =pinchTrail[pinchTrail.length - 1];
    steamCtx.beginPath();
    steamCtx.arc(p.x, p.y, 10, 0, 2*Math.PI);
    steamCtx.fill();
    return;
}

const [p0, p1, p2] = pinchTrail.slice(-3);
const segmentStart = { x: (p0.x + p1.x) /2, y: (p0.y + p1.y) /2};
const segmentEnd = {x: (p1.x + p2.x) /2, y: (p1.y + p2.y)/2};

steamCtx.beginPath();
steamCtx.lineWidth = 20;
steamCtx.lineCap = 'round';
steamCtx.lineJoin = 'round';
steamCtx.moveTo(segmentStart.x, segmentStart.y);
steamCtx.quadraticCurveTo(p1.x, p1.y, segmentEnd.x, segmentEnd.y);
steamCtx.stroke();
 }

function resetPinchTrail() {
    pinchTrail = [];
}


function drawCornerBrackets(context, centerX, centerY, options = {}) {
    const size = options.size ?? 260;
    const armLength = options.armLength ?? 40;
    const lineWidth = options.lineWidth ?? 4;
    const color = options.color ?? 'rgba(247, 251, 251, 0.9)';

    const left = centerX - size;
    const right = centerX + size;
    const top = centerY - size;
    const bottom = centerY + size;

    context.save();
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.lineCap = 'round';
    context.shadowBlur = 12;
    context.shadowColor = color;

    // Top-left L
    context.beginPath();
    context.moveTo(left, top + armLength);
    context.lineTo(left, top);
    context.lineTo(left + armLength, top);
    context.stroke();

    // Top-right L
    context.beginPath();
    context.moveTo(right - armLength, top);
    context.lineTo(right, top);
    context.lineTo(right, top + armLength);
    context.stroke();

    // Bottom-left L
    context.beginPath();
    context.moveTo(left, bottom - armLength);
    context.lineTo(left, bottom);
    context.lineTo(left + armLength, bottom);
    context.stroke();

    // Bottom-right L
    context.beginPath();
    context.moveTo(right - armLength, bottom);
    context.lineTo(right, bottom);
    context.lineTo(right, bottom - armLength);
    context.stroke();

    context.restore();
}

function drawLoop() {
    requestAnimationFrame(drawLoop);

    if (steamCvs.width !== window.innerWidth || steamCvs.height !== window.innerHeight) {
        steamCvs.width = window.innerWidth; steamCvs.height = window.innerHeight;
        steamCtx.clearRect(0, 0, steamCvs.width, steamCvs.height);
    }

    cvs.width = window.innerWidth; cvs.height = window.innerHeight;
    ctx.clearRect(0, 0, cvs.width, cvs.height);

    if (!activeImage) return;

    ctx.save();
    ctx.translate(cvs.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(activeImage, 0, 0, cvs.width, cvs.height);
    ctx.restore();

    if (latestHands && latestHands.length > 0) {
        handFrameCounter = Math.min(handFrameCounter + 2, 6);
    } else {
        handFrameCounter = Math.max(handFrameCounter - 1, 0);
    }
    debugHand = handFrameCounter >= 2;

    if (latestFace) {
        faceFrameCounter = Math.min(faceFrameCounter + 1, 6);
    } else {
        faceFrameCounter = Math.max(faceFrameCounter - 1, 0);
    }
    debugFace = faceFrameCounter >= 5;

    let currentFramePinchDetected = false;
    activeBrushPoints = [];

    if (latestFace) {
        for (const lm of latestFace) {
            if (SHOW_FACEMESH) {
            ctx.save(); ctx.shadowBlur = 10; ctx.shadowColor = "rgba(0, 255, 255, 0.8)"; ctx.strokeStyle = "rgba(0, 255, 255, 0.4)"; ctx.lineWidth = 1.5;
            const pts = [33, 133, 362, 263, 1, 61, 291, 199, 10, 152];
            const conns = [[0,1],[2,3],[0,4],[2,4],[4,5],[4,6],[5,7],[6,7],[8,9]];
            ctx.beginPath();
            for (const [s, e] of conns) {
                const startPt = lm[pts[s]], endPt = lm[pts[e]];
                ctx.moveTo((1 - startPt.x) * cvs.width, startPt.y * cvs.height);
                ctx.lineTo((1 - endPt.x) * cvs.width, endPt.y * cvs.height);
            }
            ctx.stroke(); ctx.restore();

            ctx.save(); ctx.shadowBlur = 15; ctx.shadowColor = "rgba(255, 0, 128, 0.9)"; ctx.strokeStyle = "rgba(255, 0, 128, 0.8)"; ctx.lineWidth = 2;
            const borderIds = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
            ctx.beginPath();
            for (let i = 0; i < borderIds.length; i++) {
                const pt = lm[borderIds[i]];
                if (i === 0) ctx.moveTo((1 - pt.x) * cvs.width, pt.y * cvs.height); else ctx.lineTo((1 - pt.x) * cvs.width, pt.y * cvs.height);
            }
            ctx.closePath(); ctx.stroke(); ctx.restore();

            ctx.save(); ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "rgba(0, 255, 255, 0.8)"; ctx.lineWidth = 2; ctx.shadowBlur = 8; ctx.shadowColor = "rgba(0, 255, 255, 0.8)";
            for (const id of pts) {
                ctx.beginPath(); ctx.arc((1 - lm[id].x) * cvs.width, lm[id].y * cvs.height, 3, 0, 2 * Math.PI); ctx.fill();
                ctx.beginPath(); ctx.arc((1 - lm[id].x) * cvs.width, lm[id].y * cvs.height, 6, 0, 2 * Math.PI); ctx.stroke();
            }
            ctx.restore();

        }

            const rawMouthDist = Math.hypot(lm[13].x - lm[14].x, lm[13].y - lm[14].y);
            smoothedMouthDist = smoothedMouthDist + (rawMouthDist - smoothedMouthDist) * 0.25;

            if (smoothedMouthDist > 0.042) {
                const mx = (1 - lm[0].x) * steamCvs.width;
                const my = lm[0].y * steamCvs.height;
                const size = Math.random() * 30 + 90;

                steamCtx.save();
                steamCtx.globalCompositeOperation = 'source-over';
                steamCtx.filter = 'blur(25px)';
                steamCtx.beginPath();
                steamCtx.fillStyle = 'rgba(235, 240, 250, 0.14)';
                steamCtx.arc(mx, my, size, 0, 2 * Math.PI);
                steamCtx.fill();
                steamCtx.restore();
            }
        }
    }

    if (latestHands) {
        steamCtx.save();
        steamCtx.globalCompositeOperation = 'destination-out';
        steamCtx.filter = 'blur(4px)';

        for (const lm of latestHands) {
            const thumbTip = lm[4], indexTip = lm[8], wrist = lm[0];
            const handScale = Math.hypot(indexTip.x - wrist.x, indexTip.y - wrist.y);

            if (checkClearSnapGesture(lm, handScale)) {
                steamCtx.restore(); steamCtx.save(); steamCtx.globalCompositeOperation = 'source-over'; steamCtx.clearRect(0, 0, steamCvs.width, steamCvs.height); steamCtx.restore();
                steamCtx.save(); steamCtx.globalCompositeOperation = 'destination-out'; steamCtx.filter = 'blur(4px)';
            }

            const pinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
            const normalizedPinchDist = pinchDist / handScale;

            if (normalizedPinchDist < 0.15) {
                currentFramePinchDetected = true;
                const hx = (1 - ((thumbTip.x + indexTip.x) / 2)) * steamCvs.width;
                const hy = ((thumbTip.y + indexTip.y) / 2) * steamCvs.height;

                activeBrushPoints.push({ x: hx, y: hy });
                updatePinchTrail(hx, hy);

            }
        }
        steamCtx.restore();

        for (const lm of latestHands) {
            if (checkYoGesture(lm)) triggerPhotoSequence();

            if (SHOW_HANDMESH) {

            ctx.save(); ctx.shadowBlur = 10; ctx.shadowColor = "rgba(255, 255, 255, 0.5)";
            const mirroredLm = lm.map(p => ({ x: 1 - p.x, y: p.y, z: p.z }));

            const connRef = window.mpHolistic?.HAND_CONNECTIONS || window.HAND_CONNECTIONS;
            if (connRef) {
                drawConnectors(ctx, mirroredLm, connRef, {color: 'rgba(255, 255, 255, 0.7)', lineWidth: 2});
            }
            ctx.restore();

            ctx.save(); ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "rgba(255, 200, 0, 0.8)"; ctx.lineWidth = 2; ctx.shadowBlur = 8; ctx.shadowColor = "rgba(255, 200, 0, 0.8)";
            for (const id of [4, 8, 12, 16, 20]) {
                ctx.beginPath(); ctx.arc((1 - lm[id].x) * cvs.width, lm[id].y * cvs.height, 4, 0, 2 * Math.PI); ctx.fill();
                ctx.beginPath(); ctx.arc((1 - lm[id].x) * cvs.width, lm[id].y * cvs.height, 8, 0, 2 * Math.PI); ctx.stroke();
            }
            ctx.restore();

        }

        }
    }

    if (!currentFramePinchDetected) { resetPinchTrail(); }

    if (currentFramePinchDetected) { pinchFrameCounter = Math.min(pinchFrameCounter + 1, 5); }
    else { pinchFrameCounter = Math.max(pinchFrameCounter - 1, 0); }

    if (pinchFrameCounter >= 3) debugPinch = true;
    if (pinchFrameCounter === 0) debugPinch = false;

    ctx.drawImage(steamCvs, 0, 0);

    if (activeBrushPoints.length > 0) {
        for (const pt of activeBrushPoints) {
            ctx.save(); ctx.fillStyle = "#ffffff"; ctx.shadowBlur = 12; ctx.shadowColor = "rgba(255, 255, 255, 1)"; ctx.beginPath(); ctx.arc(pt.x, pt.y, 6, 0, 2 * Math.PI); ctx.fill(); ctx.restore();
        }
    }

    ctx.save(); ctx.font = "bold 18px monospace"; ctx.textBaseline = "top"; ctx.textAlign = "left"; ctx.shadowBlur = 4; ctx.shadowColor = "black";
    ctx.fillStyle = debugFace ? "#00ffff" : "#555555"; ctx.fillText(`FACE DETECTED: ${debugFace ? "YES" : "NO"}`, 20, 20);
    ctx.fillStyle = debugHand ? "#ffcc00" : "#555555"; ctx.fillText(`HAND DETECTED: ${debugHand ? "YES" : "NO"}`, 20, 45);
    ctx.fillStyle = debugPinch ? "#ff0080" : "#555555"; ctx.fillText(`PINCH DETECTED: ${debugPinch ? "YES" : "NO"}`, 20, 70);
    ctx.restore();

    if (isCounting && countdownNum > 0) {
        drawCornerBrackets(ctx, cvs.width / 2, cvs.height / 2);
        ctx.save(); ctx.fillStyle = "rgba(255, 255, 255, 0.85)"; ctx.font = "bold 120px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.shadowBlur = 20; ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.fillText(countdownNum, cvs.width / 2, cvs.height / 2); ctx.restore();
    }

    if (flashActive) {
        ctx.save(); ctx.fillStyle = "rgba(255, 255, 255, 0.95)"; ctx.fillRect(0, 0, cvs.width, cvs.height); ctx.restore();
    }
}

async function processCameraFrame() {
    if (vid.readyState >= 2 && !isProcessing) {
        isProcessing = true;
        trackingCtx.drawImage(vid, 0, 0, trackingCvs.width, trackingCvs.height);
        await holistic.send({ image: trackingCvs });
        isProcessing = false;
    }
    requestAnimationFrame(processCameraFrame);
}

async function init() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 1920 },
                height: { ideal: 1080 },
                frameRate: { ideal: 60 }
            }
        });
        vid.srcObject = stream;
        vid.addEventListener('loadeddata', () => {
            processCameraFrame();
            drawLoop();
        });
    } catch (err) {
        console.error("Camera Setup Error:", err);
    }
}

init();