export type NodeItem = {
  id: string
  x: number
  y: number
  width: number
  height: number
  name: string
  tag?: string
}

export type PipeItem = {
  id: string
  points: number[]
  strokeWidth: number
  dashed?: boolean
}

export type DiagramData = {
  meta: { version: number }
  nodes: NodeItem[]
  pipes: PipeItem[]
}