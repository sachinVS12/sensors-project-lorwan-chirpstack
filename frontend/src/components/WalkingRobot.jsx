import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// A small 3D robot walking on the spot: hips, knees, shoulders and elbows are separate joints.
export default function WalkingRobot({ mood = null, shy = false, className = 'h-[300px]' }) {
    const box = useRef(null);
    const shyRef = useRef(shy);
    const moodRef = useRef(mood);
    useEffect(() => { moodRef.current = mood; }, [mood]);
    useEffect(() => { shyRef.current = shy; }, [shy]);

    useEffect(() => {
        const el = box.current;
        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        } catch {
            return undefined;   // no WebGL: the card keeps its text
        }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(el.clientWidth, el.clientHeight);
        el.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(32, el.clientWidth / el.clientHeight || 1, 0.1, 50);
        camera.position.set(0, 2.3, 8.4);
        camera.lookAt(0, 1.75, 0);
        scene.add(new THREE.HemisphereLight(0xffffff, 0x667080, 2.2));
        const sun = new THREE.DirectionalLight(0xffffff, 1.6);
        sun.position.set(3, 6, 5);
        scene.add(sun);

        const mat = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.15, ...extra });
        const white = mat(0xf1f3f6), dark = mat(0x1b1f27), glow = mat(0x41d8ff, { emissive: 0x1fb8e8 });
        const add = (parent, geometry, material, x = 0, y = 0, z = 0) => {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(x, y, z);
            parent.add(mesh);
            return mesh;
        };
        const round = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 4, r);
        const ball = (r) => new THREE.SphereGeometry(r, 24, 16);
        const rod = (r, h) => new THREE.CylinderGeometry(r, r, h, 20);

        const bot = new THREE.Group();
        scene.add(bot);
        add(bot, round(0.9, 0.85, 0.65, 0.25), white, 0, 1.95);
        add(bot, rod(0.16, 0.35), dark, 0, 1.4);
        add(bot, round(0.7, 0.25, 0.45, 0.1), white, 0, 1.25);
        add(bot, ball(0.09), glow, 0, 2.05, 0.32);

        const head = new THREE.Group();
        head.position.y = 2.45;
        bot.add(head);
        add(head, round(1.5, 1.25, 1.1, 0.4), white, 0, 0.6);
        add(head, round(1.18, 0.82, 0.12, 0.05), dark, 0, 0.6, 0.53);
        const eyes = [-0.26, 0.26].map((x) => add(head, round(0.22, 0.36, 0.06, 0.03), glow, x, 0.6, 0.6));
        [-0.8, 0.8].forEach((x) => { add(head, rod(0.27, 0.14), dark, x, 0.6).rotation.z = Math.PI / 2; });
        add(head, rod(0.03, 0.3), dark, 0, 1.35);
        add(head, ball(0.09), glow, 0, 1.52);

        // a limb is a joint with an upper part, and a second joint with a lower part
        const limb = (x, y, length, end) => {
            const top = new THREE.Group();
            top.position.set(x, y, 0);
            bot.add(top);
            add(top, ball(0.16), dark);
            add(top, rod(0.11, length), white, 0, -length / 2);
            const low = new THREE.Group();
            low.position.y = -length;
            top.add(low);
            add(low, ball(0.13), dark);
            add(low, rod(0.14, length), white, 0, -length / 2);
            add(low, end, white, 0, -length - 0.08, end.parameters.depth > 0.4 ? 0.12 : 0);
            return { top, low };
        };
        const legs = [-0.27, 0.27].map((x) => limb(x, 1.2, 0.5, new RoundedBoxGeometry(0.34, 0.2, 0.55, 3, 0.08)));
        const arms = [-0.63, 0.63].map((x) => limb(x, 2.2, 0.5, new RoundedBoxGeometry(0.24, 0.3, 0.24, 3, 0.09)));

        const floor = add(scene, new THREE.CircleGeometry(1.1, 40), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.1 }), 0, 0.02);
        floor.rotation.x = -Math.PI / 2;

        // where the mouse (or finger) is, seen from the robot: -1 far left / top, 1 far right / bottom
        const aim = { x: 0, y: 0 }, now = { x: 0, y: 0 };
        const clamp = (v) => Math.max(-1, Math.min(1, v));
        const follow = (e) => {
            const r = el.getBoundingClientRect();
            aim.x = clamp((e.clientX - r.left - r.width / 2) / (window.innerWidth / 2));
            aim.y = clamp((e.clientY - r.top - r.height / 3) / (window.innerHeight / 2));
        };

        let turn = 0;   // eases to half a circle while the robot is shy and turns its back
        let last = null, since = 0;   // the current mood and when it began
        const draw = (ms) => {
            if (!el.clientWidth || !el.clientHeight) return;   // hidden (login page on a narrow screen): nothing to draw
            turn += ((shyRef.current ? Math.PI : 0) - turn) * 0.1;
            now.x += (aim.x - now.x) * 0.08;   // ease toward the mouse so turns are smooth
            now.y += (aim.y - now.y) * 0.08;
            const t = ms / 1000, step = t * 4;
            [0, 1].forEach((i) => {
                const s = Math.sin(step + i * Math.PI);
                legs[i].top.rotation.x = s * 0.55;
                legs[i].low.rotation.x = Math.max(0, Math.cos(step + i * Math.PI)) * 0.9;
                arms[i].top.rotation.x = -s * 0.6;
                arms[i].top.rotation.z = i ? 0.18 : -0.18;
                arms[i].low.rotation.x = -0.45 - Math.max(0, -s) * 0.35;
            });
            bot.position.y = Math.abs(Math.cos(step)) * 0.08;
            bot.rotation.y = now.x * 0.7 + turn;
            bot.position.x = now.x * 0.35;
            head.rotation.y = now.x * 0.25;
            head.rotation.x = now.y * 0.3;
            head.rotation.z = Math.sin(step) * 0.03;
            eyes.forEach((eye) => { eye.scale.y = t % 4 > 3.85 ? 0.1 : 1; });
            // gestures, only where a mood is given (the login page)
            const m = moodRef.current;
            if (m !== last) { last = m; since = t; }
            const age = t - since;
            arms[1].low.rotation.z = 0;
            if (m === 'idle' && t % 7 < 2.5) {          // waves hello now and then
                arms[1].top.rotation.set(0, 0, 2.5);
                arms[1].low.rotation.set(0, 0, Math.sin(t * 9) * 0.6);
            } else if (m === 'name') {                  // nods while you type your name
                head.rotation.x += Math.sin(t * 6) * 0.18;
            } else if (m === 'checking') {              // spins and hops while signing in
                bot.rotation.y += age * 6;
                bot.position.y = Math.abs(Math.sin(t * 8)) * 0.1;
            } else if (m === 'oops' && age < 1.6) {     // shakes its head after a wrong login
                head.rotation.y += Math.sin(t * 16) * 0.5;
                arms.forEach((arm, i) => { arm.top.rotation.set(0, 0, i ? 1.3 : -1.3); });
            }
            renderer.render(scene, camera);
        };
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) draw(0);
        else {
            window.addEventListener('pointermove', follow);
            window.addEventListener('pointerdown', follow);
            renderer.setAnimationLoop(draw);
        }

        const resize = new ResizeObserver(() => {
            if (!el.clientWidth || !el.clientHeight) return;
            renderer.setSize(el.clientWidth, el.clientHeight);
            camera.aspect = el.clientWidth / el.clientHeight;
            camera.updateProjectionMatrix();
            renderer.render(scene, camera);
        });
        resize.observe(el);

        return () => {
            window.removeEventListener('pointermove', follow);
            window.removeEventListener('pointerdown', follow);
            resize.disconnect();
            renderer.setAnimationLoop(null);
            scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
            renderer.dispose();
            renderer.forceContextLoss();   // browsers allow only a few WebGL contexts: give this one back now
            renderer.domElement.remove();
        };
    }, []);

    return <div ref={box} aria-hidden="true" className={`w-full overflow-hidden ${className}`} />;
}
