import { useEffect, useRef, useState } from "react";

type WebGpuRenderer = import("three/webgpu").WebGPURenderer;

type Disposable = {
	dispose: () => void;
};

import { HeroSceneFallback } from "./hero-scene-fallback";

export function HeroScene() {
	const hostRef = useRef<HTMLDivElement>(null);
	const [status, setStatus] = useState<"loading" | "ready" | "fallback">(
		"loading",
	);

	useEffect(() => {
		let cancelled = false;
		let renderer: WebGpuRenderer | undefined;
		let animationStarted = false;
		const disposables: Disposable[] = [];
		function dispose() {
			if (animationStarted && renderer) {
				renderer.setAnimationLoop(null);
				animationStarted = false;
			}
			if (renderer) {
				renderer.domElement.remove();
				renderer.dispose();
				renderer = undefined;
			}
			for (const disposable of disposables) disposable.dispose();
			disposables.length = 0;
			window.removeEventListener("resize", handleResize);
			motionQuery?.removeEventListener("change", handleMotionPreference);
		}

		let camera: import("three").PerspectiveCamera | undefined;
		let scene: import("three").Scene | undefined;
		let motionQuery: MediaQueryList | undefined;
		let reduceMotion = false;
		let animatedGroup: import("three").Group | undefined;
		const movingBlocks: Array<{
			mesh: import("three").Mesh;
			baseX: number;
			phase: number;
			speed: number;
		}> = [];
		const clock = { elapsed: 0, previous: 0 };
		let animate: (() => void) | undefined;

		function renderStaticFrame() {
			if (!renderer || !scene || !camera) return;
			renderer.render(scene, camera);
		}

		function stopAnimation() {
			if (!renderer) return;
			renderer.setAnimationLoop(null);
			animationStarted = false;
		}

		function startAnimation() {
			const currentAnimation = animate;
			if (
				!renderer ||
				!currentAnimation ||
				cancelled ||
				reduceMotion ||
				animationStarted
			)
				return;
			clock.previous = performance.now() / 1000;
			renderer.setAnimationLoop(currentAnimation);
			animationStarted = true;
		}

		function handleResize() {
			const currentHost = hostRef.current;
			if (!renderer || !camera || !currentHost) return;
			const width = currentHost.clientWidth || 640;
			const height = currentHost.clientHeight || 540;
			camera.aspect = width / height;
			camera.updateProjectionMatrix();
			renderer.setSize(width, height, false);
			if (reduceMotion && animate) renderStaticFrame();
		}

		function handleMotionPreference(event: MediaQueryListEvent) {
			if (reduceMotion === event.matches) return;
			reduceMotion = event.matches;
			if (!renderer) return;
			if (reduceMotion) {
				renderStaticFrame();
				stopAnimation();
			} else {
				startAnimation();
			}
		}

		function addDisposable<T extends Disposable>(resource: T): T {
			disposables.push(resource);
			return resource;
		}

		async function initialize() {
			if (!("gpu" in navigator) || !navigator.gpu) {
				if (!cancelled) setStatus("fallback");
				return;
			}

			try {
				const THREE = await import("three/webgpu");
				const TSL = await import("three/tsl");
				if (cancelled) return;

				const nextRenderer = new THREE.WebGPURenderer({ antialias: true });
				renderer = nextRenderer;
				await nextRenderer.init();
				nextRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
				if (cancelled) {
					dispose();
					return;
				}

				scene = new THREE.Scene();
				scene.background = new THREE.Color(0x0f0f11);
				scene.fog = new THREE.Fog(0x0f0f11, 10, 23);
				camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
				camera.position.set(8.2, 5.8, 9.2);
				camera.lookAt(0, 0.8, 0);

				const ambient = new THREE.AmbientLight(0x697080, 1.7);
				scene.add(ambient);
				const keyLight = new THREE.DirectionalLight(0xc5d4ff, 3.2);
				keyLight.position.set(-4, 8, 6);
				scene.add(keyLight);
				const fillLight = new THREE.DirectionalLight(0x7ba2ff, 1.1);
				fillLight.position.set(5, 3, -4);
				scene.add(fillLight);

				function material(
					colorValue: number,
					roughness = 0.72,
					metalness = 0.12,
				) {
					const nextMaterial = new THREE.MeshStandardNodeMaterial();
					nextMaterial.colorNode = TSL.color(colorValue);
					nextMaterial.roughnessNode = TSL.float(roughness);
					nextMaterial.metalnessNode = TSL.float(metalness);
					return addDisposable(nextMaterial);
				}

				const floorGeometry = addDisposable(
					new THREE.BoxGeometry(12, 0.16, 7.6),
				);
				const floor = new THREE.Mesh(floorGeometry, material(0x17171a, 0.9));
				floor.position.y = -0.18;
				scene.add(floor);

				const laneGeometry = addDisposable(
					new THREE.BoxGeometry(9.6, 0.16, 1.12),
				);
				const laneMaterial = material(0x24252a, 0.76, 0.28);
				for (const z of [-2.2, 0, 2.2]) {
					const lane = new THREE.Mesh(laneGeometry, laneMaterial);
					lane.position.set(0, 0.02, z);
					scene.add(lane);
				}

				const railGeometry = addDisposable(
					new THREE.BoxGeometry(9.9, 0.07, 0.07),
				);
				const railMaterial = material(0x4b4e57, 0.54, 0.65);
				for (const z of [-2.72, -1.68, -0.52, 0.52, 1.68, 2.72]) {
					const rail = new THREE.Mesh(railGeometry, railMaterial);
					rail.position.set(0, 0.18, z);
					scene.add(rail);
				}

				const machineGeometry = addDisposable(
					new THREE.BoxGeometry(0.86, 1.32, 0.82),
				);
				const machineMaterials = [
					material(0x30333b, 0.7, 0.45),
					material(0x353944, 0.68, 0.42),
					material(0x2b3038, 0.72, 0.48),
				];
				for (const [laneIndex, z] of [-2.2, 0, 2.2].entries()) {
					for (const x of [-3.35, -1.08, 1.19, 3.46]) {
						const machine = new THREE.Mesh(
							machineGeometry,
							machineMaterials[laneIndex],
						);
						machine.position.set(x, 0.82, z);
						scene.add(machine);
					}
				}

				const capGeometry = addDisposable(
					new THREE.BoxGeometry(0.98, 0.08, 0.95),
				);
				const capMaterial = material(0x464a55, 0.52, 0.52);
				for (const z of [-2.2, 0, 2.2]) {
					for (const x of [-3.35, -1.08, 1.19, 3.46]) {
						const cap = new THREE.Mesh(capGeometry, capMaterial);
						cap.position.set(x, 1.52, z);
						scene.add(cap);
					}
				}

				const signalMaterial = addDisposable(
					new THREE.MeshStandardNodeMaterial(),
				);
				const signalEmissive = TSL.uniform(0.18);
				signalMaterial.colorNode = TSL.color(0x4ec98f);
				signalMaterial.emissiveNode = TSL.color(0x4ec98f).mul(signalEmissive);
				signalMaterial.roughnessNode = TSL.float(0.45);
				signalMaterial.metalnessNode = TSL.float(0.18);
				const signalGeometry = addDisposable(
					new THREE.BoxGeometry(0.16, 0.16, 0.16),
				);
				for (const z of [-2.2, 0, 2.2]) {
					const signal = new THREE.Mesh(signalGeometry, signalMaterial);
					signal.position.set(3.46, 1.67, z);
					scene.add(signal);
				}

				const blockGeometry = addDisposable(
					new THREE.BoxGeometry(0.54, 0.22, 0.68),
				);
				const blockColors = [0x7ba2ff, 0x9aa3b8, 0x4ec98f, 0x68718a];
				const blockMaterials = blockColors.map((colorValue) =>
					material(colorValue, 0.62, 0.26),
				);
				animatedGroup = new THREE.Group();
				scene.add(animatedGroup);
				for (const [index, x] of [
					-3.55, -2.3, -1.05, 0.2, 1.45, 2.7,
				].entries()) {
					const mesh = new THREE.Mesh(
						blockGeometry,
						blockMaterials[index % blockMaterials.length],
					);
					mesh.position.set(x, 0.26, index % 2 === 0 ? -2.2 : 0);
					animatedGroup.add(mesh);
					movingBlocks.push({
						mesh,
						baseX: x,
						phase: index * 0.7,
						speed: 0.45 + index * 0.04,
					});
				}

				const supportGeometry = addDisposable(
					new THREE.BoxGeometry(0.1, 2.7, 0.1),
				);
				const supportMaterial = material(0x4b4e57, 0.55, 0.6);
				for (const x of [-4.65, 4.65]) {
					for (const z of [-2.85, 2.85]) {
						const support = new THREE.Mesh(supportGeometry, supportMaterial);
						support.position.set(x, 1.22, z);
						scene.add(support);
					}
				}
				const overheadGeometry = addDisposable(
					new THREE.BoxGeometry(9.5, 0.1, 0.1),
				);
				const overhead = new THREE.Mesh(overheadGeometry, railMaterial);
				overhead.position.set(0, 2.56, 0);
				scene.add(overhead);

				motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
				reduceMotion = motionQuery.matches;
				motionQuery.addEventListener("change", handleMotionPreference);
				window.addEventListener("resize", handleResize);
				const currentHost = hostRef.current;
				if (!currentHost) {
					dispose();
					return;
				}
				currentHost.appendChild(nextRenderer.domElement);
				nextRenderer.domElement.setAttribute("aria-hidden", "true");
				nextRenderer.domElement.setAttribute("data-renderer", "webgpu");
				handleResize();

				animate = () => {
					if (!renderer || !scene || !camera) return;
					const now = performance.now() / 1000;
					const delta = Math.min(now - clock.previous, 0.05);
					clock.previous = now;
					if (!reduceMotion) {
						clock.elapsed += delta;
						for (const block of movingBlocks) {
							block.mesh.position.x =
								block.baseX +
								Math.sin(clock.elapsed * block.speed + block.phase) * 0.12;
						}
						if (animatedGroup) {
							animatedGroup.rotation.y = Math.sin(clock.elapsed * 0.22) * 0.018;
						}
					}
					renderer.render(scene, camera);
				};

				if (reduceMotion) {
					renderStaticFrame();
					nextRenderer.setAnimationLoop(null);
				} else {
					startAnimation();
				}
				if (!cancelled) setStatus("ready");
			} catch {
				dispose();
				if (!cancelled) setStatus("fallback");
			}
		}

		void initialize();
		return () => {
			cancelled = true;
			dispose();
		};
	}, []);

	return (
		<div className="hero-scene-stage" ref={hostRef}>
			{status !== "ready" && (
				<HeroSceneFallback
					message={
						status === "loading"
							? "Preparing factory view"
							: "WebGPU scene unavailable"
					}
				/>
			)}
		</div>
	);
}
