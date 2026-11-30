import {
  Bot, BookOpen, Brain, Briefcase, Calendar, ChartColumn, Code, Coffee, Compass, DollarSign, FlaskConical, GraduationCap,
  Heart, Inbox, Languages, Lightbulb, Mail, Megaphone, Music, Palette, PenLine, Rocket, Search, Shield, ShoppingCart, Sparkles,
  Terminal, Users, Wrench, Zap, type LucideIcon,
} from 'lucide-react';

/** Icons a bot can use as its avatar, keyed by the name stored in `personas.avatar`. */
export const BOT_ICONS: Record<string, LucideIcon> = {
  bot: Bot, code: Code, terminal: Terminal, 'pen-line': PenLine, 'graduation-cap': GraduationCap, 'chart-column': ChartColumn,
  languages: Languages, inbox: Inbox, mail: Mail, calendar: Calendar, briefcase: Briefcase, users: Users, megaphone: Megaphone,
  rocket: Rocket, lightbulb: Lightbulb, brain: Brain, search: Search, 'book-open': BookOpen, 'flask-conical': FlaskConical,
  palette: Palette, music: Music, heart: Heart, coffee: Coffee, compass: Compass, 'shopping-cart': ShoppingCart,
  'dollar-sign': DollarSign, shield: Shield, wrench: Wrench, zap: Zap, sparkles: Sparkles,
};
