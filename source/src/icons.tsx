import {createElement as reactElement} from 'react'
import {
  createElement, Flag, Plus, Minus, Undo2, Redo2, StepBack, StepForward, Play, Pause,
  SkipBack, SkipForward, Volume2, VolumeX, Captions, Maximize, RotateCcw, Download, List,
  Crosshair, Search, SlidersHorizontal, WandSparkles, Pencil, Sparkles, ChevronUp, ChevronDown,
  ChevronLeft, ChevronRight, RefreshCw, Music, Check, X, Grid3x3, Eye, EyeOff, LockKeyhole,
  LockKeyholeOpen, Diamond, ArrowUp, ArrowDown, Star, Move, Type, LogOut, CircleDot,
  LayoutGrid, Folder, Clock, Bot, HardDrive, PanelLeft, Film, Ellipsis, AudioLines, ZoomIn, ZoomOut,
  Layers, Clapperboard, MonitorPlay, MousePointer2, History, NotebookPen, Upload,
  Scissors, Repeat, ArrowRightFromLine, ArrowLeftToLine, Scan, Images, AudioWaveform,
  RectangleHorizontal, Circle, Settings2, CodeXml, Image, ImagePlus, Eraser, LayoutList,
  PanelRight, Hand, Slash, PanelTop,
} from 'lucide'

const library = {
  flag:Flag, plus:Plus, minus:Minus, undo:Undo2, redo:Redo2, stepL:StepBack, stepR:StepForward,
  play:Play, pause:Pause, prev:SkipBack, next:SkipForward, sound:Volume2, mute:VolumeX, cc:Captions,
  full:Maximize, reset:RotateCcw, download:Download, list:List, focus:Crosshair, search:Search,
  settings:SlidersHorizontal, magic:WandSparkles, edit:Pencil, sparkles:Sparkles, up:ChevronUp,
  arrow:ChevronDown, left:ChevronLeft, right:ChevronRight, refresh:RefreshCw, music:Music, check:Check,
  close:X, grid:Grid3x3, eye:Eye, hidden:EyeOff, lock:LockKeyhole, unlock:LockKeyholeOpen,
  animation:Diamond, arrowUp:ArrowUp, arrowDown:ArrowDown, star:Star, move:Move, type:Type,
  exit:LogOut, preview:Play, status:CircleDot, home:LayoutGrid, folder:Folder, clock:Clock,
  bot:Bot, disk:HardDrive, panel:PanelLeft, film:Film, pen:Pencil, update:RefreshCw, more:Ellipsis,
  audio:AudioLines, zoomin:ZoomIn, zoomout:ZoomOut,
  layers:Layers, slate:Clapperboard, monitor:MonitorPlay, pointer:MousePointer2, history:History,
  notes:NotebookPen, upload:Upload, cut:Scissors, repeat:Repeat, in:ArrowRightFromLine, out:ArrowLeftToLine,
  fit:Scan, images:Images, wave:AudioWaveform, rect:RectangleHorizontal, circle:Circle,
  sliders:Settings2, code:CodeXml, image:Image, addImage:ImagePlus, clear:Eraser, listView:LayoutList,
  panelRight:PanelRight, hand:Hand, line:Slash, sequence:PanelTop,
}
export type IconName = keyof typeof library
export function icon(name:IconName, size=15) {
  const svg=createElement(library[name])
  svg.setAttribute('class','cfIcon')
  svg.setAttribute('aria-hidden','true')
  svg.setAttribute('width',String(size))
  svg.setAttribute('height',String(size))
  return svg
}
export function iconButton(button:HTMLButtonElement, name:IconName, label:string) {
  button.replaceChildren(icon(name))
  button.title=label
  button.setAttribute('aria-label',label)
  return button
}
export function Icon({name,size=16,fill=false}:{name:IconName;size?:number;fill?:boolean}) {
  return <svg className="cfIcon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
    stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill={fill?'currentColor':'none'}>
    {library[name].map(([tag,attrs],key)=>reactElement(tag,{...attrs,key}))}
  </svg>
}
