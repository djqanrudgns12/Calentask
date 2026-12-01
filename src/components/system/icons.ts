import type { LucideIcon } from 'lucide-react'
import {
  Activity,
  AlertTriangle,
  Archive,
  BarChart3,
  Bell,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Columns3,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Folder,
  Globe,
  GraduationCap,
  GripVertical,
  Heart,
  HelpCircle,
  Home,
  KeyRound,
  LayoutGrid,
  List,
  ListTodo,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Monitor,
  Moon,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Table2,
  Tag,
  Trash2,
  Upload,
  User,
  Utensils,
  X,
} from 'lucide-react'

/**
 * 사이드바 16개 탭 + 설정 내비 키 타입 (모두 Lucide 24×24 표준 광학 그리드로 단일화)
 */
export type NavMonoIconKey =
  | 'home'
  | 'calendar'
  | 'agenda'
  | 'notes'
  | 'meals'
  | 'school'
  | 'sheet'
  | 'import'
  | 'insights'
  | 'templates'
  | 'anniversary'
  | 'tags'
  | 'sync'
  | 'tidy'
  | 'shookshok'
  | 'trash'
  | 'settings'

export const UI_GLYPH_MAP: Record<string, LucideIcon> = {
  // Navigation & Top-level Tabs (Lucide 24×24 unified optical center)
  home: Home,
  calendar: Calendar,
  agenda: ListTodo,
  notes: FileText,
  meals: Utensils,
  school: GraduationCap,
  sheet: Table2,
  import: Download,
  insights: BarChart3,
  templates: LayoutGrid,
  anniversary: Heart,
  tags: Tag,
  sync: RefreshCw,
  tidy: CheckSquare,
  shookshok: Activity,
  trash: Trash2,
  settings: Settings,

  // General UI Glyphs
  alert: AlertTriangle,
  archive: Archive,
  bell: Bell,
  calendarPlus: CalendarPlus,
  check: Check,
  checkCircle: CheckCircle2,
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  chevronUp: ChevronUp,
  clock: Clock,
  columns: Columns3,
  copy: Copy,
  download: Download,
  externalLink: ExternalLink,
  eye: Eye,
  eyeOff: EyeOff,
  fileText: FileText,
  filter: Filter,
  folder: Folder,
  globe: Globe,
  grip: GripVertical,
  help: HelpCircle,
  key: KeyRound,
  grid: LayoutGrid,
  list: List,
  lock: Lock,
  logout: LogOut,
  mapPin: MapPin,
  menu: Menu,
  monitor: Monitor,
  moon: Moon,
  dots: MoreHorizontal,
  panelLeft: PanelLeft,
  edit: Pencil,
  pin: Pin,
  plus: Plus,
  refresh: RefreshCw,
  restore: RotateCcw,
  search: Search,
  shield: Shield,
  sliders: SlidersHorizontal,
  sparkles: Sparkles,
  star: Star,
  sun: Sun,
  tag: Tag,
  upload: Upload,
  user: User,
  close: X,
}

export type UiGlyphKey = keyof typeof UI_GLYPH_MAP | NavMonoIconKey
