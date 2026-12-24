// All shapes use the same number of points. Point i always travels
// to point i on the next surface, so we can morph without creating particles.
type Point = { x: number; y: number; z: number };

const TAU = 2 * Math.PI;
const RINGS = 150;
const SAMPLES = 13;
const COUNT = RINGS * SAMPLES;

const MORPH_MS = 1250;
const CYCLE_MS = 10_000;
const TRAIL_MS = 55; // Increase for a longer afterglow during a drag or morph.
const SPIN = 0.28;   // Radians per second.
const HOLD_MS = 250;

// This (2, 3) torus knot circles the center twice and rises and falls three times.
function knotCenter(t: number): Point {
    const radius = 1.56 + 0.55 * Math.cos(3 * t);
    return {
        x: radius * Math.cos(2 * t),
        y: radius * Math.sin(2 * t),
        z: 0.66 * Math.sin(3 * t),
    };
}

function trefoil(): Point[] {
    const points: Point[] = [];
    for (let i = 0; i < RINGS; i++) {
        const t = TAU * i / RINGS;
        const center = knotCenter(t);
        const next = knotCenter(t + 0.0005);
        const prev = knotCenter(t - 0.0005);

        // The tangent points along the curve. Two perpendicular unit vectors
        // give us a little circular cross-section perpendicular to that tangent.
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        const dz = next.z - prev.z;
        const flat = Math.hypot(dx, dy);
        const length = Math.hypot(dx, dy, dz);
        const u = { x: dy / flat, y: -dx / flat, z: 0 };
        const v = { x: -dz * u.y / length, y: dz * u.x / length, z: -flat / length };
        const radius = 0.255 + 0.047 * Math.sin(3 * t);

        for (let j = 0; j < SAMPLES; j++) {
            const angle = TAU * j / SAMPLES;
            const a = radius * Math.cos(angle);
            const b = radius * Math.sin(angle);
            points.push({
                x: center.x + a * u.x + b * v.x,
                y: center.y + a * u.y + b * v.y,
                z: center.z + b * v.z,
            });
        }
    }
    return points;
}

function mobius(): Point[] {
    return Array.from({ length: COUNT }, (_, i) => {
        const angle = TAU * Math.floor(i / SAMPLES) / RINGS;
        const across = 1.6 * ((i % SAMPLES) / (SAMPLES - 1) - 0.5);
        // The strip twists half a turn as we travel once around the circle.
        const radius = 1.48 + across * Math.cos(angle / 2);
        return {
            x: radius * Math.cos(angle),
            y: radius * Math.sin(angle),
            z: across * Math.sin(angle / 2),
        };
    });
}

function lorenz(): Point[] {
    // The Lorenz system describes a chaotic trajectory in three dimensions.
    const sigma = 10, rho = 28, beta = 8 / 3;
    const dt = 0.005;
    let p: Point = { x: 1, y: 1, z: 1 };

    function derivative(p: Point): Point {
        return {
            x: sigma * (p.y - p.x),
            y: p.x * (rho - p.z) - p.y,
            z: p.x * p.y - beta * p.z,
        };
    }

    function offset(p: Point, v: Point, h: number): Point {
        return { x: p.x + v.x * h, y: p.y + v.y * h, z: p.z + v.z * h };
    }

    // Fourth-order Runge-Kutta integration approximates the next state by
    // combining slopes at the start, middle, and end of each time step.
    function step() {
        const k1 = derivative(p);
        const k2 = derivative(offset(p, k1, dt / 2));
        const k3 = derivative(offset(p, k2, dt / 2));
        const k4 = derivative(offset(p, k3, dt));
        p = {
            x: p.x + dt / 6 * (k1.x + 2 * k2.x + 2 * k3.x + k4.x),
            y: p.y + dt / 6 * (k1.y + 2 * k2.y + 2 * k3.y + k4.y),
            z: p.z + dt / 6 * (k1.z + 2 * k2.z + 2 * k3.z + k4.z),
        };
    }

    // Skip the initial transient and sample exactly COUNT points along
    // the trajectory so the existing point-by-point morph still works.
    for (let i = 0; i < 3000; i++) step();
    const points = Array.from({ length: COUNT }, () => {
        for (let i = 0; i < 6; i++) step();
        // Display the classic x-z butterfly projection front-on.
        return { x: p.x, y: -p.z, z: p.y };
    });

    // Center the trajectory and uniformly scale it to the other shapes'
    // size. This preserves its proportions and keeps it inside the canvas.
    const center = { x: 0, y: -25, z: 0 };
    const radius = Math.max(...points.map(p =>
        Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)
    ));
    const scale = 2.35 / radius;
    return points.map(p => ({
        x: (p.x - center.x) * scale,
        y: (p.y - center.y) * scale,
        z: (p.z - center.z) * scale,
    }));
}

export function mountArtifact(button: HTMLButtonElement) {
    const canvas = button.querySelector("canvas");
    if (!canvas) throw new Error("Artifact canvas not found.");
    const container = button.parentElement;
    const annotation = container?.querySelector(".artifact-annotation");
    const annotationName = container?.querySelector(".artifact-annotation-name");
    const annotationDescription = container?.querySelector(".artifact-annotation-description");
    const instructions = button.getAttribute("aria-description");
    if (!container || !annotation || !annotationName || !annotationDescription || !instructions) {
        throw new Error("Artifact annotation or instructions not found.");
    }
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Artifact requires a Canvas 2D context.");
    const ctx = context;

    const trefoilShape = { name: "Trefoil knot", description: "the simplest nontrivial knot.", points: trefoil() };
    const shapes = [
        trefoilShape,
        { name: "Möbius strip", description: "one surface, one boundary.", points: mobius() },
        { name: "Lorenz attractor", description: "deterministic chaos.", points: lorenz() },
    ];
    let index = 0;
    let source = shapes[0].points;
    const current = source.map(point => ({ ...point }));
    let progress = 1;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let spinning = !reduced.matches;
    let pitch = 0.7, yaw = -0.45, roll = 0.19;
    let width = 0, height = 0;
    let lastTime = 0, frameId = 0;
    let pointer: number | null = null;
    let startX = 0, startY = 0, startYaw = 0, startPitch = 0;
    let dragged = false;
    let afterglow = 0;
    let cycleTime = 0;
    let hover: { x: number; y: number } | null = null;
    let holding = false, pressStarted = 0, suppressClick = false;
    let lastPointerX = 0, lastPointerY = 0, lastPointerTime = 0;
    let yawVelocity = 0, pitchVelocity = 0;
    let physicsMoving = false;
    const offsetX = new Float32Array(COUNT), offsetY = new Float32Array(COUNT);
    const velocityX = new Float32Array(COUNT), velocityY = new Float32Array(COUNT);
    const projectedX = new Float32Array(COUNT), projectedY = new Float32Array(COUNT);

    function updateAnnotation() {
        const shape = shapes[index];
        annotationName.textContent = shape.name;
        annotationDescription.textContent = `— ${shape.description}`;
        annotation.classList.toggle("artifact-annotation-left", shape === trefoilShape);
        button.setAttribute("aria-label", shape.name + ". Change shape");
        button.setAttribute("aria-description", `${shape.description} ${instructions}`);
    }
    updateAnnotation();

    function morph() {
        // Snapshot the current shape, so clicking again mid-morph never snaps.
        cycleTime = 0;
        source = current.map(point => ({ ...point }));
        index = (index + 1) % shapes.length;
        updateAnnotation();
        progress = 0;
        requestDraw();
    }

    function interpolate(dt: number) {
        progress = reduced.matches ? 1 : Math.min(1, progress + dt / MORPH_MS);
        // Smoothstep eases both ends of the journey to zero velocity.
        const t = progress * progress * (3 - 2 * progress);
        const target = shapes[index].points;
        for (let i = 0; i < COUNT; i++) {
            const a = source[i], b = target[i], p = current[i];
            p.x = a.x + (b.x - a.x) * t;
            p.y = a.y + (b.y - a.y) * t;
            p.z = a.z + (b.z - a.z) * t;
        }
    }

    function draw(dt: number, moving: boolean) {
        // CRT persistence: erase a fraction of the previous dots each frame.
        // Erasing alpha keeps the background transparent. Exponential decay
        // gives trails the same lifetime on 60 Hz and 120 Hz displays.
        const lifetime = moving ? TRAIL_MS : 15;
        const fade = 1 - Math.exp(-dt / lifetime);
        const trails = !reduced.matches && (moving || (spinning && pointer === null));
        if (!trails) {
            ctx.clearRect(0, 0, width, height);
        } else {
            ctx.globalCompositeOperation = "destination-out";
            ctx.globalAlpha = fade;
            ctx.fillStyle = "black";
            ctx.fillRect(0, 0, width, height);
            ctx.globalCompositeOperation = "source-over";
        }

        const cx = Math.cos(pitch), sx = Math.sin(pitch);
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        const cz = Math.cos(roll), sz = Math.sin(roll);
        const scale = Math.min(width, height) * 0.179;
        const unit = Math.min(width, height);
        const seconds = dt / 1000;
        const damping = Math.exp(-9 * seconds);
        let unsettled = false;
        // Higher refresh rates deposit more dots per second. Dim each pass accordingly.
        const intensity = trails ? Math.min(1, dt / 19) : 1;
        ctx.fillStyle = "#39ff88";

        for (let i = 0; i < COUNT; i++) {
            const p = current[i];
            // Rotate around X, Y and Z, keeping the original points unchanged.
            const y1 = p.y * cx - p.z * sx;
            const z1 = p.y * sx + p.z * cx;
            const x2 = p.x * cy + z1 * sy;
            const depth = z1 * cy - p.x * sy;
            const x = x2 * cz - y1 * sz;
            const y = x2 * sz + y1 * cz;

            // Perspective makes nearby dots spread apart, brighten and grow.
            const zoom = scale * 7.5 / (7.5 - depth);
            const size = depth > 0 ? 1.65 : 1.1;
            const baseX = x * zoom / unit, baseY = y * zoom / unit;
            projectedX[i] = baseX;
            projectedY[i] = baseY;

            if (!reduced.matches) {
                // Offsets are in screen-space units so each particle springs back
                // to its own rotating, morphing point without changing the geometry.
                const targetX = holding ? -baseX * 0.97 : 0;
                const targetY = holding ? -baseY * 0.97 : 0;
                let ax = (targetX - offsetX[i]) * 32;
                let ay = (targetY - offsetY[i]) * 32;
                if (hover && pointer === null && !holding) {
                    const dx = hover.x - baseX - offsetX[i];
                    const dy = hover.y - baseY - offsetY[i];
                    const distance = Math.hypot(dx, dy);
                    if (distance < 0.4) {
                        const attraction = 18 * (1 - distance / 0.4) ** 2;
                        ax += dx * attraction;
                        ay += dy * attraction;
                    }
                }
                velocityX[i] = (velocityX[i] + ax * seconds) * damping;
                velocityY[i] = (velocityY[i] + ay * seconds) * damping;
                offsetX[i] += velocityX[i] * seconds;
                offsetY[i] += velocityY[i] * seconds;
                if (Math.abs(ax) + Math.abs(ay) > 0.003 ||
                    Math.abs(velocityX[i]) + Math.abs(velocityY[i]) > 0.001) {
                    unsettled = true;
                }
            }
            ctx.globalAlpha = intensity * Math.max(0.15, Math.min(0.95, 0.5 + depth * 0.18));
            ctx.fillRect(width / 2 + x * zoom + offsetX[i] * unit - size / 2,
                         height / 2 + y * zoom + offsetY[i] * unit - size / 2, size, size);
        }
        ctx.globalAlpha = 1;
        return unsettled;
    }

    // Keep at most one frame queued. Stop scheduling when paused or offscreen.
    let visible = false;
    function requestDraw() {
        if (visible && width > 0 && height > 0 && !frameId) frameId = requestAnimationFrame(frame);
    }

    function frame(now: number) {
        frameId = 0;
        const elapsed = lastTime ? now - lastTime : 0;
        const dt = lastTime ? Math.min(elapsed, 50) : 16;
        lastTime = now;
        if (pointer !== null && !dragged && !holding && !reduced.matches && now - pressStarted >= HOLD_MS) {
            holding = true;
            physicsMoving = true;
        }
        if (spinning && pointer === null) {
            yaw += SPIN * dt / 1000;
            roll += 0.075 * dt / 1000;
            if (!reduced.matches) {
                cycleTime += elapsed;
                if (cycleTime >= CYCLE_MS) morph();
            }
        }
        if (pointer === null && !reduced.matches) {
            yaw += yawVelocity * dt / 1000;
            pitch += pitchVelocity * dt / 1000;
            const friction = Math.exp(-2.5 * dt / 1000);
            yawVelocity *= friction;
            pitchVelocity *= friction;
            if (Math.abs(yawVelocity) < 0.005) yawVelocity = 0;
            if (Math.abs(pitchVelocity) < 0.005) pitchVelocity = 0;
        }
        if (progress < 1) interpolate(dt);
        // Let a drag trail fade away even if the finger stops moving.
        afterglow = reduced.matches ? 0 : Math.max(0, afterglow - dt);
        const momentum = pointer === null && (yawVelocity !== 0 || pitchVelocity !== 0);
        const moving = progress < 1 || afterglow > 0 || physicsMoving || holding || momentum;
        physicsMoving = draw(dt, moving);
        const waitingForHold = pointer !== null && !dragged && !holding && !reduced.matches;
        if ((spinning && pointer === null) || progress < 1 || afterglow > 0 ||
            physicsMoving || momentum || waitingForHold) requestDraw();
        else lastTime = 0;
    }

    function resize() {
        // An in-flow canvas would make its bitmap size feed back into the button size.
        if (getComputedStyle(canvas).position !== "absolute") {
            console.error("Artifact styles are missing; canvas sizing stopped to prevent a resize loop.");
            return;
        }
        const bounds = button.getBoundingClientRect();
        width = bounds.width;
        height = bounds.height;
        if (!width || !height) return;

        // Draw in CSS pixels while keeping dots sharp on Retina displays.
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pixelWidth = Math.round(width * dpr);
        const pixelHeight = Math.round(height * dpr);
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
            canvas.width = pixelWidth;
            canvas.height = pixelHeight;
        }
        ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
        requestDraw();
    }

    new ResizeObserver(resize).observe(button);
    // A window can move between screens without changing its CSS dimensions.
    let resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    function resolutionChanged() {
        resolution.removeEventListener("change", resolutionChanged);
        resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
        resolution.addEventListener("change", resolutionChanged);
        resize();
    }
    resolution.addEventListener("change", resolutionChanged);
    new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) requestDraw();
        else {
            cancelAnimationFrame(frameId);
            frameId = lastTime = 0;
        }
    }).observe(button);

    document.addEventListener("visibilitychange", () => {
        lastTime = 0;
    });

    function updateHover(e: PointerEvent) {
        if (e.pointerType !== "mouse" || reduced.matches) return;
        const bounds = button.getBoundingClientRect();
        const x = e.clientX - bounds.left, y = e.clientY - bounds.top;
        const unit = Math.min(width, height);
        hover = unit && x >= 0 && x <= bounds.width && y >= 0 && y <= bounds.height
            ? { x: (x - width / 2) / unit, y: (y - height / 2) / unit }
            : null;
        physicsMoving = true;
        requestDraw();
    }

    function releaseParticles() {
        for (let i = 0; i < COUNT; i++) {
            let x = projectedX[i] + offsetX[i], y = projectedY[i] + offsetY[i];
            let distance = Math.hypot(x, y);
            if (distance < 0.01) {
                x = projectedX[i];
                y = projectedY[i];
                distance = Math.hypot(x, y);
            }
            if (distance > 0) {
                velocityX[i] += x / distance * 1.8;
                velocityY[i] += y / distance * 1.8;
            }
        }
        physicsMoving = true;
    }

    // Pointer capture keeps a drag working even when it leaves the canvas.
    button.addEventListener("pointerdown", e => {
        if (!e.isPrimary || e.button !== 0 || pointer !== null) return;
        if (e.pointerType === "touch") button.dataset.annotationTouch = "";
        pointer = e.pointerId;
        button.setPointerCapture(pointer);
        startX = e.clientX;
        startY = e.clientY;
        startYaw = yaw;
        startPitch = pitch;
        dragged = false;
        holding = false;
        suppressClick = false;
        hover = null;
        yawVelocity = pitchVelocity = 0;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        lastPointerTime = e.timeStamp;
        pressStarted = performance.now();
        requestDraw();
    });
    button.addEventListener("pointermove", e => {
        if (pointer !== e.pointerId) {
            if (pointer === null) updateHover(e);
            return;
        }
        const dx = e.clientX - startX, dy = e.clientY - startY;
        if (holding || (!dragged && Math.hypot(dx, dy) < 6)) return;
        dragged = true;
        afterglow = TRAIL_MS * 4;
        yaw = startYaw + dx * 0.008;
        pitch = startPitch + dy * 0.008;
        const seconds = Math.max((e.timeStamp - lastPointerTime) / 1000, 0.001);
        yawVelocity = Math.max(-5, Math.min(5, (e.clientX - lastPointerX) * 0.008 / seconds));
        pitchVelocity = Math.max(-5, Math.min(5, (e.clientY - lastPointerY) * 0.008 / seconds));
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        lastPointerTime = e.timeStamp;
        requestDraw();
    });
    button.addEventListener("pointerenter", e => {
        if (pointer === null) updateHover(e);
    });
    button.addEventListener("pointerleave", () => {
        hover = null;
        physicsMoving = true;
        requestDraw();
    });
    function endPointer(e: PointerEvent, cancelled: boolean) {
        if (pointer !== e.pointerId) return;
        suppressClick = dragged || holding;
        if (holding && !cancelled && !reduced.matches) releaseParticles();
        if (cancelled || reduced.matches || !dragged) yawVelocity = pitchVelocity = 0;
        else {
            const friction = Math.exp(-Math.max(0, e.timeStamp - lastPointerTime) / 100);
            yawVelocity *= friction;
            pitchVelocity *= friction;
        }
        holding = false;
        pointer = null;
        if (!cancelled) updateHover(e);
        requestDraw();
    }
    button.addEventListener("pointerup", e => endPointer(e, false));
    button.addEventListener("pointercancel", e => endPointer(e, true));
    button.addEventListener("lostpointercapture", e => endPointer(e, true));
    document.addEventListener("pointerdown", e => {
        if (e.target instanceof Node && !container.contains(e.target)) {
            delete button.dataset.annotationTouch;
        }
    });
    button.addEventListener("blur", () => {
        delete button.dataset.annotationTouch;
    });
    button.addEventListener("click", e => {
        // Keyboard and assistive technology clicks have detail 0.
        if (!suppressClick || e.detail === 0) morph();
        suppressClick = false;
    });
    button.addEventListener("keydown", e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        switch (e.key.toLowerCase()) {
            case "arrowleft":  yaw -= 0.1; break;
            case "arrowright": yaw += 0.1; break;
            case "arrowup":    pitch -= 0.1; break;
            case "arrowdown":  pitch += 0.1; break;
            case "p":
                if (!e.repeat) {
                    spinning = !spinning;
                    yawVelocity = pitchVelocity = 0;
                }
                break;
            default: return;
        }
        e.preventDefault();
        requestDraw();
    });
    reduced.addEventListener("change", () => {
        spinning = !reduced.matches;
        if (reduced.matches) {
            hover = null;
            holding = false;
            yawVelocity = pitchVelocity = 0;
            offsetX.fill(0);
            offsetY.fill(0);
            velocityX.fill(0);
            velocityY.fill(0);
            physicsMoving = false;
        }
        requestDraw();
    });
}
