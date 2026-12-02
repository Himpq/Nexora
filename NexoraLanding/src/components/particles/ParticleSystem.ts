/**
 * Nexora 动态向量引力场：
 * 1. 鼠标不动时自发保持周期性呼吸、微幅公转轨迹与切向涡旋，保证全时动态。
 * 2. 粒子近场呈现向量节点与近邻神经突触连线（Synaptic Links），区别于普通短线。
 * 3. 远场粒子保持波状律动，呈现活体向量检索与知识流动的质感。
 */

type Particle = {
    homeX: number;
    homeY: number;
    x: number;
    y: number;
    phase: number;
    speed: number;
    tone: string;
};

type Point = { x: number; y: number };

/* Nexora 专属品牌色盘：冷青蓝、科技靛蓝、紫珀与深曜石 */
const PALETTE = ["#1a73e8", "#3b82f6", "#6366f1", "#8b5cf6", "#0f172a"];

const GRID_GAP = 32;
const BASE_RING_RADIUS = 160;
const SPRING = 0.08;
const FOLLOW = 0.055;
const CONNECT_DISTANCE = 48;

export class ParticleSystem {
    private readonly context: CanvasRenderingContext2D;
    private readonly resizeObserver: ResizeObserver;
    private readonly visibilityObserver: IntersectionObserver;
    private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    private particles: Particle[] = [];
    private width = 0;
    private height = 0;
    private frame = 0;
    private visible = true;
    private pointer: Point | null = null;
    private attractor: Point = { x: 0, y: 0 };

    constructor(private readonly canvas: HTMLCanvasElement) {
        this.context = canvas.getContext("2d")!;
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.visibilityObserver = new IntersectionObserver(([entry]) => this.setVisible(entry.isIntersecting));
    }

    mount(): void {
        this.resize();
        this.resizeObserver.observe(this.canvas);
        this.visibilityObserver.observe(this.canvas);

        const host = this.canvas.parentElement!;
        host.addEventListener("pointermove", this.onPointerMove);
        host.addEventListener("pointerleave", this.onPointerLeave);

        this.start();
    }

    destroy(): void {
        cancelAnimationFrame(this.frame);
        this.resizeObserver.disconnect();
        this.visibilityObserver.disconnect();

        const host = this.canvas.parentElement!;
        host.removeEventListener("pointermove", this.onPointerMove);
        host.removeEventListener("pointerleave", this.onPointerLeave);
    }

    private readonly onPointerMove = (event: PointerEvent): void => {
        const rect = this.canvas.getBoundingClientRect();
        this.pointer = {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
        };
    };

    private readonly onPointerLeave = (): void => {
        this.pointer = null;
    };

    private setVisible(visible: boolean): void {
        this.visible = visible;

        if (visible) {
            this.start();
        }
    }

    private start(): void {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(this.tick);
    }

    /** 响应尺寸变化并重新按网格初始化点阵分布 */
    private resize(): void {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        this.width = this.canvas.clientWidth;
        this.height = this.canvas.clientHeight;
        this.canvas.width = this.width * ratio;
        this.canvas.height = this.height * ratio;
        this.context.setTransform(ratio, 0, 0, ratio, 0, 0);

        this.particles = this.createParticles();
        this.attractor = { x: this.width / 2, y: this.height * 0.45 };

        if (this.reducedMotion) {
            this.draw(0);
        }
    }

    private createParticles(): Particle[] {
        const particles: Particle[] = [];

        for (let y = GRID_GAP / 2; y < this.height; y += GRID_GAP) {

            for (let x = GRID_GAP / 2; x < this.width; x += GRID_GAP) {
                const homeX = x + (Math.random() - 0.5) * GRID_GAP * 0.75;
                const homeY = y + (Math.random() - 0.5) * GRID_GAP * 0.75;

                particles.push({
                    homeX,
                    homeY,
                    x: homeX,
                    y: homeY,
                    phase: Math.random() * Math.PI * 2,
                    speed: 0.8 + Math.random() * 0.6,
                    tone: PALETTE[Math.floor(Math.random() * PALETTE.length)],
                });
            }
        }

        return particles;
    }

    private readonly tick = (time: number): void => {

        if (!this.visible || this.reducedMotion) {
            return;
        }

        this.followTarget(time);
        this.draw(time);
        this.frame = requestAnimationFrame(this.tick);
    };

    /**
     * 引力中心追踪计算：
     * 无论鼠标是否移动，或鼠标悬停保持静止时，引力点均叠加平滑的李萨如微公转，
     * 驱动粒子时刻处于生命力流转状态。
     */
    private followTarget(time: number): void {
        const seconds = time / 1000;

        // 鼠标静止时的微幅生命力公转（半径 22px）
        const microOrbitX = Math.sin(seconds * 1.6) * 22;
        const microOrbitY = Math.cos(seconds * 2.0) * 16;

        let targetX = 0;
        let targetY = 0;

        if (this.pointer) {
            targetX = this.pointer.x + microOrbitX;
            targetY = this.pointer.y + microOrbitY;
        } else {
            // 无鼠标时的大范围自动巡航漂移
            targetX = this.width / 2 + Math.sin(seconds * 0.45) * this.width * 0.25;
            targetY = this.height * 0.44 + Math.cos(seconds * 0.65) * this.height * 0.16;
        }

        this.attractor.x += (targetX - this.attractor.x) * FOLLOW;
        this.attractor.y += (targetY - this.attractor.y) * FOLLOW;
    }

    private draw(time: number): void {
        const seconds = time / 1000;
        const ctx = this.context;
        ctx.clearRect(0, 0, this.width, this.height);

        // 动态呼吸环半径：带有波浪呼吸律动
        const dynamicRadius = BASE_RING_RADIUS + Math.sin(seconds * 2.2) * 20;

        const activeParticles: Particle[] = [];

        for (const particle of this.particles) {
            this.moveParticle(particle, seconds, dynamicRadius);

            const dx = particle.x - this.attractor.x;
            const dy = particle.y - this.attractor.y;
            const dist = Math.hypot(dx, dy) || 1;

            if (dist < dynamicRadius * 1.35) {
                activeParticles.push(particle);
            }

            this.drawParticle(particle, dist, dynamicRadius);
        }

        // 绘制近邻高能粒子之间的突触连线（Nexora 向量关系网络特色）
        this.drawSynapticLinks(activeParticles);
    }

    /**
     * 粒子运动计算：
     * 1. 基础波状游走（Wave Flux）
     * 2. 引力排斥形成空心环
     * 3. 切向轻微涡旋（Vortex Force），使环周粒子即便鼠标不动也会保持旋转流动
     */
    private moveParticle(particle: Particle, seconds: number, radius: number): void {
        const wave = Math.sin(seconds * particle.speed + particle.phase) * 4.5;
        const waveCross = Math.cos(seconds * (particle.speed * 0.8) + particle.phase) * 4.5;

        const dx = particle.homeX - this.attractor.x;
        const dy = particle.homeY - this.attractor.y;
        const distance = Math.hypot(dx, dy) || 1;

        // 环形排斥推力
        const push = Math.max(0, radius - distance) * 0.95;

        // 切向涡旋力（围绕引力中心的旋转流动）
        const angle = Math.atan2(dy, dx);
        const swirlStrength = Math.max(0, 1 - Math.abs(distance - radius) / (radius * 0.8));
        const swirl = swirlStrength * 16 * Math.sin(seconds * 1.5 + particle.phase * 0.5);

        const targetX = particle.homeX + wave + (dx / distance) * push - Math.sin(angle) * swirl;
        const targetY = particle.homeY + waveCross + (dy / distance) * push + Math.cos(angle) * swirl;

        particle.x += (targetX - particle.x) * SPRING;
        particle.y += (targetY - particle.y) * SPRING;
    }

    /** 绘制单个粒子：近处拉长成指向外侧的流向线，并带微光节点 */
    private drawParticle(particle: Particle, distance: number, radius: number): void {
        const dx = particle.x - this.attractor.x;
        const dy = particle.y - this.attractor.y;
        const influence = this.smoothstep(radius * 2.4, radius * 0.92, distance);
        const length = 1.6 + influence * 8.5;
        const ux = dx / distance;
        const uy = dy / distance;

        const ctx = this.context;
        ctx.save();
        ctx.lineCap = "round";
        ctx.strokeStyle = particle.tone;
        ctx.fillStyle = particle.tone;

        ctx.globalAlpha = 0.16 + influence * 0.74;
        ctx.lineWidth = 1.4 + influence * 1.4;

        ctx.beginPath();
        ctx.moveTo(particle.x - ux * length * 0.5, particle.y - uy * length * 0.5);
        ctx.lineTo(particle.x + ux * length * 0.5, particle.y + uy * length * 0.5);
        ctx.stroke();

        // 处于高响应区间的粒子末端绘制向量端点
        if (influence > 0.45) {
            ctx.beginPath();
            ctx.arc(particle.x + ux * length * 0.5, particle.y + uy * length * 0.5, 1.6, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }

    /** 在近邻活跃粒子之间绘制神经网络连线，展现向量关系网 */
    private drawSynapticLinks(actives: Particle[]): void {
        const ctx = this.context;
        ctx.save();
        ctx.lineWidth = 0.8;

        const len = actives.length;

        for (let i = 0; i < len; i++) {
            const p1 = actives[i];

            for (let j = i + 1; j < len; j++) {
                const p2 = actives[j];
                const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);

                if (d < CONNECT_DISTANCE) {
                    const alpha = (1 - d / CONNECT_DISTANCE) * 0.28;
                    ctx.strokeStyle = p1.tone;
                    ctx.globalAlpha = alpha;
                    ctx.beginPath();
                    ctx.moveTo(p1.x, p1.y);
                    ctx.lineTo(p2.x, p2.y);
                    ctx.stroke();
                }
            }
        }

        ctx.restore();
    }

    private smoothstep(edgeFar: number, edgeNear: number, value: number): number {
        const t = Math.min(1, Math.max(0, (edgeFar - value) / (edgeFar - edgeNear)));

        return t * t * (3 - 2 * t);
    }
}
