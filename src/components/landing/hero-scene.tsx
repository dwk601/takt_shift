import { useEffect, useRef, useState } from "react";
import { HeroSceneFallback } from "./hero-scene-fallback";

type WebGpuRenderer = import("three/webgpu").WebGPURenderer;
type HeroSceneStatus = "loading" | "ready" | "fallback";

type Disposable = {
	dispose: () => void;
};

const STATION_X = [-3.35, -1.08, 1.19, 3.46];
const LANE_Z = [-2.2, 0, 2.2];
const BLOCK_Y = 0.26;
const TAKT_BEAT = 2.4;
const LANE_PHASE = TAKT_BEAT / 3;
const DWELL_FRACTION = 0.42;
const SIGNAL_DIM = 0.18;
const SIGNAL_BRIGHT = 0.85;
const GANTRY_PERIOD = 10.5;
const GANTRY_X_MIN = -4.35;
const GANTRY_X_MAX = 4.35;
const GANTRY_Y = 2.7;
const STATION_COUNT = STATION_X.length;
const STATION_SPACING = STATION_X[1] - STATION_X[0];
const CAMERA_FOV = 34;
const CAMERA_X = 8.2;
const CAMERA_Y = 5.8;
const CAMERA_Z = 9.2;
const CAMERA_TARGET_Y = 0.8;

function smoothstep(t: number) {
	const x = t < 0 ? 0 : t > 1 ? 1 : t;
	return x * x * (3 - 2 * x);
}

function wrapUnit(value: number, period: number) {
	return ((value % period) + period) % period;
}

function laneTravel(elapsed: number, laneIndex: number) {
	const laneTime = Math.max(0, elapsed - laneIndex * LANE_PHASE);
	const cycle = wrapUnit(laneTime, TAKT_BEAT);
	const beatIndex = Math.floor(laneTime / TAKT_BEAT);
	const beatFraction = cycle / TAKT_BEAT;
	const travelT =
		beatFraction <= DWELL_FRACTION
			? 0
			: (beatFraction - DWELL_FRACTION) / (1 - DWELL_FRACTION);
	return { beatIndex, travelT };
}

function blockPose(elapsed: number, laneIndex: number, stationIndex: number) {
	const { beatIndex, travelT } = laneTravel(elapsed, laneIndex);
	const fromIndex = wrapUnit(stationIndex + beatIndex, STATION_COUNT);
	const toIndex = wrapUnit(fromIndex + 1, STATION_COUNT);
	const eased = smoothstep(travelT);
	if (fromIndex !== STATION_COUNT - 1) {
		const fromX = STATION_X[fromIndex];
		const toX = STATION_X[toIndex];
		return {
			x: fromX + (toX - fromX) * eased,
			scale: 1,
		};
	}
	if (travelT < 0.5) {
		const local = smoothstep(travelT * 2);
		return {
			x: STATION_X[fromIndex] + STATION_SPACING * local,
			scale: 1 - local,
		};
	}
	const local = smoothstep((travelT - 0.5) * 2);
	return {
		x: STATION_X[toIndex] - STATION_SPACING * (1 - local),
		scale: local,
	};
}

function signalLevel(elapsed: number, laneIndex: number) {
	const { travelT } = laneTravel(elapsed, laneIndex);
	const pulse = travelT <= 0 ? 0 : smoothstep(1 - Math.abs(travelT * 2 - 1));
	return SIGNAL_DIM + (SIGNAL_BRIGHT - SIGNAL_DIM) * pulse;
}

function gantryX(elapsed: number) {
	const cycle = wrapUnit(elapsed, GANTRY_PERIOD) / GANTRY_PERIOD;
	const triangle = cycle < 0.5 ? cycle * 2 : 2 - cycle * 2;
	return GANTRY_X_MIN + (GANTRY_X_MAX - GANTRY_X_MIN) * smoothstep(triangle);
}

export function HeroScene() {
	const hostRef = useRef<HTMLDivElement>(null);
	const [status, setStatus] = useState<HeroSceneStatus>("loading");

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
			if (handleThemeChange) {
				colorSchemeQuery?.removeEventListener("change", handleThemeChange);
			}
			themeObserver?.disconnect();
			hostResizeObserver?.disconnect();
		}

		let camera: import("three").PerspectiveCamera | undefined;
		let scene: import("three").Scene | undefined;
		let motionQuery: MediaQueryList | undefined;
		let colorSchemeQuery: MediaQueryList | undefined;
		let themeObserver: MutationObserver | undefined;
		let hostResizeObserver: ResizeObserver | undefined;
		let handleThemeChange: (() => void) | undefined;
		let reduceMotion = false;
		const movingBlocks: Array<{
			mesh: import("three").Mesh;
			laneIndex: number;
			stationIndex: number;
		}> = [];
		const signalEmissives: Array<{ value: number }> = [];
		let carriage: import("three").Mesh | undefined;
		const clock = { elapsed: 0, previous: 0 };
		let animate: (() => void) | undefined;

		function applyPose(elapsed: number) {
			for (const block of movingBlocks) {
				const pose = blockPose(elapsed, block.laneIndex, block.stationIndex);
				block.mesh.position.x = pose.x;
				block.mesh.scale.setScalar(pose.scale);
			}
			for (const [laneIndex, uniform] of signalEmissives.entries()) {
				uniform.value = signalLevel(elapsed, laneIndex);
			}
			if (carriage) {
				carriage.position.x = gantryX(elapsed);
			}
		}

		function renderStaticFrame() {
			if (!renderer || !scene || !camera) return;
			applyPose(clock.elapsed);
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
			const aspect = width / height;
			const pull = aspect < 1.1 ? 1 + (1.1 - aspect) * 0.42 : 1;
			camera.aspect = aspect;
			camera.fov = Math.min(
				CAMERA_FOV * (aspect < 1 ? 1 + (1 - aspect) * 0.35 : 1),
				46,
			);
			camera.position.set(CAMERA_X * pull, CAMERA_Y * pull, CAMERA_Z * pull);
			camera.lookAt(0, CAMERA_TARGET_Y, 0);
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
				nextRenderer.toneMapping = THREE.NeutralToneMapping;
				nextRenderer.shadowMap.enabled = true;
				if (cancelled) {
					dispose();
					return;
				}

				function readTokenColor(token: string) {
					const raw = getComputedStyle(document.documentElement)
						.getPropertyValue(token)
						.trim();
					return new THREE.Color(raw.length > 0 ? raw : 0x18181b);
				}

				function tokenLuma(token: string) {
					const color = readTokenColor(token);
					return color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
				}

				const themeColorBindings: Array<{
					uniform: { value: import("three").Color };
					read: () => import("three").Color;
				}> = [];

				function bindColor(read: () => import("three").Color) {
					const uniform = TSL.uniform(read());
					themeColorBindings.push({ uniform, read });
					return uniform;
				}

				function material(
					read: () => import("three").Color,
					roughness = 0.72,
					metalness = 0.12,
				) {
					const nextMaterial = new THREE.MeshStandardNodeMaterial();
					nextMaterial.colorNode = bindColor(read);
					nextMaterial.roughnessNode = TSL.float(roughness);
					nextMaterial.metalnessNode = TSL.float(metalness);
					return addDisposable(nextMaterial);
				}

				scene = new THREE.Scene();
				const backgroundColor = readTokenColor("--bg");
				scene.background = backgroundColor;
				const sceneFog = new THREE.Fog(backgroundColor.clone(), 10, 23);
				scene.fog = sceneFog;
				camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 40);
				camera.position.set(CAMERA_X, CAMERA_Y, CAMERA_Z);
				camera.lookAt(0, CAMERA_TARGET_Y, 0);

				const ambient = new THREE.AmbientLight(0x697080, 1.7);
				scene.add(ambient);
				const keyLight = new THREE.DirectionalLight(0xc5d4ff, 3.2);
				keyLight.position.set(-4, 8, 6);
				keyLight.castShadow = true;
				keyLight.shadow.mapSize.set(1024, 1024);
				keyLight.shadow.camera.left = -7;
				keyLight.shadow.camera.right = 7;
				keyLight.shadow.camera.top = 6;
				keyLight.shadow.camera.bottom = -6;
				keyLight.shadow.camera.near = 1;
				keyLight.shadow.camera.far = 22;
				keyLight.shadow.bias = -0.0008;
				scene.add(keyLight);
				const fillLight = new THREE.DirectionalLight(0x7ba2ff, 1.1);
				fillLight.position.set(5, 3, -4);
				scene.add(fillLight);

				const floorGeometry = addDisposable(
					new THREE.BoxGeometry(12, 0.16, 7.6),
				);
				const floor = new THREE.Mesh(
					floorGeometry,
					material(() => readTokenColor("--surface"), 0.9),
				);
				floor.position.y = -0.18;
				floor.receiveShadow = true;
				scene.add(floor);

				const laneGeometry = addDisposable(
					new THREE.BoxGeometry(9.6, 0.16, 1.12),
				);
				const laneMaterial = material(
					() => readTokenColor("--surface-raised"),
					0.76,
					0.28,
				);
				for (const z of LANE_Z) {
					const lane = new THREE.Mesh(laneGeometry, laneMaterial);
					lane.position.set(0, 0.02, z);
					lane.receiveShadow = true;
					scene.add(lane);
				}

				const railGeometry = addDisposable(
					new THREE.BoxGeometry(9.9, 0.07, 0.07),
				);
				const railMaterial = material(
					() =>
						readTokenColor("--fg-muted").lerp(
							readTokenColor("--surface-raised"),
							0.28,
						),
					0.54,
					0.65,
				);
				for (const z of [-2.72, -1.68, -0.52, 0.52, 1.68, 2.72]) {
					const rail = new THREE.Mesh(railGeometry, railMaterial);
					rail.position.set(0, 0.18, z);
					scene.add(rail);
				}

				const machineGeometry = addDisposable(
					new THREE.BoxGeometry(0.86, 1.32, 0.82),
				);
				const machineMaterials = [0.1, 0.18, 0.26].map((mix) =>
					material(
						() =>
							readTokenColor("--surface-raised").lerp(
								readTokenColor("--fg-muted"),
								mix,
							),
						0.7,
						0.45,
					),
				);
				for (const [laneIndex, z] of LANE_Z.entries()) {
					for (const x of STATION_X) {
						const machine = new THREE.Mesh(
							machineGeometry,
							machineMaterials[laneIndex],
						);
						machine.position.set(x, 0.82, z);
						machine.castShadow = true;
						scene.add(machine);
					}
				}

				const capGeometry = addDisposable(
					new THREE.BoxGeometry(0.98, 0.08, 0.95),
				);
				const capMaterial = material(
					() =>
						readTokenColor("--fg-muted").lerp(
							readTokenColor("--surface-raised"),
							0.45,
						),
					0.52,
					0.52,
				);
				for (const z of LANE_Z) {
					for (const x of STATION_X) {
						const cap = new THREE.Mesh(capGeometry, capMaterial);
						cap.position.set(x, 1.52, z);
						cap.castShadow = true;
						scene.add(cap);
					}
				}

				const stemGeometry = addDisposable(
					new THREE.BoxGeometry(0.08, 0.32, 0.08),
				);
				const stemMaterial = material(
					() => readTokenColor("--fg-muted"),
					0.5,
					0.55,
				);
				const signalGeometry = addDisposable(
					new THREE.BoxGeometry(0.2, 0.2, 0.2),
				);
				const signalColor = TSL.uniform(readTokenColor("--ok"));
				themeColorBindings.push({
					uniform: signalColor,
					read: () => readTokenColor("--ok"),
				});
				for (const z of LANE_Z) {
					const stem = new THREE.Mesh(stemGeometry, stemMaterial);
					stem.position.set(3.46, 1.72, z);
					scene.add(stem);
					const signalMaterial = addDisposable(
						new THREE.MeshStandardNodeMaterial(),
					);
					const signalEmissive = TSL.uniform(SIGNAL_DIM);
					signalMaterial.colorNode = signalColor;
					signalMaterial.emissiveNode = signalColor.mul(signalEmissive);
					signalMaterial.roughnessNode = TSL.float(0.45);
					signalMaterial.metalnessNode = TSL.float(0.18);
					signalEmissives.push(signalEmissive);
					const signal = new THREE.Mesh(signalGeometry, signalMaterial);
					signal.position.set(3.46, 1.96, z);
					scene.add(signal);
				}

				const blockGeometry = addDisposable(
					new THREE.BoxGeometry(0.54, 0.22, 0.68),
				);
				const blockReads = [
					() => readTokenColor("--accent"),
					() => readTokenColor("--fg-muted"),
					() => readTokenColor("--ok"),
					() =>
						readTokenColor("--surface-raised").lerp(
							readTokenColor("--fg-muted"),
							0.4,
						),
				];
				const blockMaterials = blockReads.map((read) =>
					material(read, 0.62, 0.26),
				);
				const animatedGroup = new THREE.Group();
				scene.add(animatedGroup);
				for (const [laneIndex, z] of LANE_Z.entries()) {
					for (const [stationIndex, x] of STATION_X.entries()) {
						const mesh = new THREE.Mesh(
							blockGeometry,
							blockMaterials[
								(laneIndex + stationIndex) % blockMaterials.length
							],
						);
						mesh.position.set(x, BLOCK_Y, z);
						mesh.castShadow = true;
						animatedGroup.add(mesh);
						movingBlocks.push({ mesh, laneIndex, stationIndex });
					}
				}

				const supportGeometry = addDisposable(
					new THREE.BoxGeometry(0.1, 2.7, 0.1),
				);
				const supportMaterial = material(
					() =>
						readTokenColor("--fg-muted").lerp(
							readTokenColor("--surface-raised"),
							0.22,
						),
					0.55,
					0.6,
				);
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

				const carriageGeometry = addDisposable(
					new THREE.BoxGeometry(0.38, 0.18, 0.34),
				);
				const carriageMaterial = material(
					() => readTokenColor("--fg-muted"),
					0.5,
					0.7,
				);
				carriage = new THREE.Mesh(carriageGeometry, carriageMaterial);
				carriage.position.set(GANTRY_X_MIN, GANTRY_Y, 0);
				carriage.castShadow = true;
				scene.add(carriage);

				handleThemeChange = () => {
					if (!scene || !renderer) return;
					const bg = readTokenColor("--bg");
					backgroundColor.copy(bg);
					sceneFog.color.copy(bg);
					const dark = tokenLuma("--bg") < 0.5;
					sceneFog.near = dark ? 10 : 16;
					sceneFog.far = dark ? 24 : 32;
					for (const binding of themeColorBindings) {
						binding.uniform.value.copy(binding.read());
					}
					ambient.color.copy(readTokenColor(dark ? "--fg-muted" : "--surface"));
					ambient.intensity = dark ? 1.45 : 1.9;
					keyLight.color
						.copy(readTokenColor(dark ? "--fg" : "--bg"))
						.lerp(
							readTokenColor(dark ? "--surface" : "--surface-raised"),
							dark ? 0.18 : 0.35,
						);
					keyLight.intensity = dark ? 2.7 : 2.15;
					fillLight.color.copy(
						readTokenColor(dark ? "--fg-muted" : "--surface-raised"),
					);
					fillLight.intensity = dark ? 0.85 : 0.5;
					renderer.toneMappingExposure = dark ? 1.06 : 1;
					if (reduceMotion) renderStaticFrame();
				};

				motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
				reduceMotion = motionQuery.matches;
				motionQuery.addEventListener("change", handleMotionPreference);
				window.addEventListener("resize", handleResize);
				const currentHost = hostRef.current;
				if (!currentHost) {
					dispose();
					return;
				}
				colorSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
				colorSchemeQuery.addEventListener("change", handleThemeChange);
				themeObserver = new MutationObserver(handleThemeChange);
				themeObserver.observe(document.documentElement, {
					attributes: true,
					attributeFilter: ["data-theme"],
				});
				hostResizeObserver = new ResizeObserver(handleResize);
				hostResizeObserver.observe(currentHost);
				currentHost.appendChild(nextRenderer.domElement);
				nextRenderer.domElement.setAttribute("aria-hidden", "true");
				nextRenderer.domElement.setAttribute("data-renderer", "webgpu");
				handleThemeChange();
				handleResize();

				animate = () => {
					if (!renderer || !scene || !camera) return;
					const now = performance.now() / 1000;
					const delta = Math.min(now - clock.previous, 0.05);
					clock.previous = now;
					if (!reduceMotion) {
						clock.elapsed += delta;
						applyPose(clock.elapsed);
					}
					renderer.render(scene, camera);
				};

				applyPose(clock.elapsed);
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
		<div className="hero-scene-stage" data-status={status} ref={hostRef}>
			<HeroSceneFallback
				message={
					status === "fallback"
						? "WebGPU scene unavailable"
						: "Preparing factory view"
				}
			/>
		</div>
	);
}
