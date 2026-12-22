import { App, TFile, View } from 'obsidian'
import { AllCanvasNodeData, CanvasData } from 'obsidian/canvas'

export interface CanvasView extends View { canvas?: Canvas; file?: TFile | null; save?(): Promise<void> }
export interface CanvasMenu { menuEl: HTMLElement; containerEl?: HTMLElement; canvas: Canvas; render(...args: unknown[]): unknown }

interface CanvasBounds { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number }

export interface CanvasNode {
	id: string
	app: App
	canvas: Canvas
	child: Partial<CanvasNode>
	color: string
	containerEl: HTMLElement
	contentEl: HTMLElement
	height: number
	initialized: boolean
	isEditing: boolean
	nodeEl: HTMLElement
	text: string
	unknownData: Record<string, string>
	width: number
	x: number
	y: number
	zIndex: number
	file?: { path: string; stat?: TFile['stat'] }
	subpath?: string
	focus(): void
	getBBox?(): CanvasBounds
	getData(): AllCanvasNodeData
	initialize(): void
	moveAndResize(options: MoveAndResizeOptions): void
	render(): void
	setData(data: Partial<AllCanvasNodeData>): void
	setText(text: string): Promise<void>
	showMenu(): void
	startEditing(): void
}

export interface MoveAndResizeOptions {
	x: number
	y: number
	width: number
	height: number
}

export interface CanvasEdge {
	getData?(): import('obsidian/canvas').CanvasEdgeData
	fromSide?: import('obsidian/canvas').NodeSide
	toSide?: import('obsidian/canvas').NodeSide
	fromEnd?: string
	toEnd?: string
	lineGroupEl?: SVGGElement
	wrapperEl?: SVGGElement
	lineEndGroupEl?: SVGGElement
	path?: SVGPathElement
	id: string
	from: { node: CanvasNode; side: string }
	to: { node: CanvasNode; side: string }
}

export interface Canvas {
	app?: App
	view?: CanvasView
	menu?: CanvasMenu
	edgeContainerEl?: SVGSVGElement
	edges: CanvasEdge[]
	selection: Set<CanvasNode>
	nodes: Map<string, CanvasNode>
	readonly?: boolean
	zIndexCounter?: number
	getContainingNodes?(bounds: CanvasBounds): CanvasNode[]
	getViewportNodes?(excludeSelection: boolean): CanvasNode[]
	options?: { snapToObjects?: boolean }
	canSnap?(event: PointerEvent): boolean
	config?: { minContainerDimension?: number }
	snapDistance?: number
	clearSnapPoints?(): void
	endSnapPointRendering?(): void
	nodeInteractionLayer?: { target?: CanvasNode; interactionEl: HTMLElement; setTarget(node: CanvasNode | null): void }
	wrapperEl: HTMLElement | null
	/** Native layer that owns the viewport's translate/scale transform. */
	canvasEl?: HTMLElement
	/** Obsidian internal: center of the current viewport in canvas coordinates. */
	posCenter?: () => { x: number; y: number }
	/** Obsidian internal viewport state, present on some Canvas builds. */
	x?: number
	y?: number
	tx?: number
	ty?: number
	zoom?: number
	tZoom?: number
	scale?: number
	zoomCenter?: { x: number; y: number } | null
	finishViewportAnimation?: boolean
	addNode(node: CanvasNode): void
	createTextNode(options: CreateNodeOptions): CanvasNode
	deselectAll(): void
	getData(): CanvasData
	getEdgesForNode(node: CanvasNode): CanvasEdge[]
	importData(data: { nodes: object[]; edges: object[] }): void
	markViewportChanged?(): void
	panTo?(x: number, y: number): void
	removeEdge?(edge: CanvasEdge): void
	overrideHistory?(): void
	requestPushHistory?: { run?(): void }
	removeNode(node: CanvasNode): void
	requestFrame(): Promise<void>
	requestSave(): Promise<void>
	selectOnly(node: CanvasNode, startEditing: boolean): void
	setViewport?(x: number, y: number, zoom: number): void
	zoomToBbox?(bbox: { minX: number; minY: number; maxX: number; maxY: number; width?: number; height?: number }): void
	zoomToSelection?(): void
}

export interface CreateNodeOptions {
	text: string
	pos?: { x: number; y: number }
	position?: 'left' | 'right' | 'top' | 'bottom'
	size?: { height?: number; width?: number }
	focus?: boolean
}
