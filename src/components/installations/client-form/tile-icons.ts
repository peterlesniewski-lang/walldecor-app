import {
  AirVent, ArrowUpFromLine, BrickWall, ChartNoAxesColumnIncreasing, Check, CircleHelp, Columns3,
  DoorOpen, Droplets, Heater, Lightbulb, PanelsTopLeft, Plug, TriangleRight, Tv, type LucideIcon,
} from 'lucide-react'

export const tileIcons: Record<string, LucideIcon> = {
  window: PanelsTopLeft, door: DoorOpen, radiator: Heater, cabinet: Columns3,
  slope: TriangleRight, ac: AirVent, tv: Tv, lamp: Lightbulb, tall: ArrowUpFromLine,
  damage: BrickWall, stairs: ChartNoAxesColumnIncreasing, outlet: Plug, moisture: Droplets,
  none: Check, unknown: CircleHelp,
}
