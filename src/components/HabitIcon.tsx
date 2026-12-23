import React from 'react';
import {
  Target,
  BookOpen,
  Dumbbell,
  Droplets,
  Brain,
  Zap,
  Code,
  PenTool,
  Coffee,
  Heart,
  Clock,
  Briefcase,
  Music,
  Feather,
  Activity,
  Award,
  type LucideIcon
} from 'lucide-react';

import { HABIT_ICON_LIST } from '@/lib/habitIcons';

export interface IconDefinition {
  key: string;
  label: string;
  Icon: LucideIcon;
}

const ICON_COMPONENTS: Record<string, LucideIcon> = {
  target: Target,
  book: BookOpen,
  dumbbell: Dumbbell,
  droplets: Droplets,
  brain: Brain,
  zap: Zap,
  code: Code,
  pen: PenTool,
  coffee: Coffee,
  heart: Heart,
  clock: Clock,
  briefcase: Briefcase,
  music: Music,
  feather: Feather,
  activity: Activity,
  award: Award
};

export const HABIT_ICONS: IconDefinition[] = HABIT_ICON_LIST.map((item) => ({
  ...item,
  Icon: ICON_COMPONENTS[item.key] || Target
}));

interface HabitIconProps {
  iconKey: string;
  className?: string;
}

export const HabitIcon: React.FC<HabitIconProps> = ({ iconKey, className = 'w-4 h-4' }) => {
  const found = HABIT_ICONS.find((item) => item.key === iconKey);
  const IconComponent = found ? found.Icon : Target;
  return <IconComponent className={className} />;
};
