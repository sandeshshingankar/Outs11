import { Search, Plus, Send, GraduationCap, Pencil, Trash2, Bookmark, Megaphone, Users, Briefcase, ArrowRight, Check, X, MessageCircle, CreditCard, ClipboardList, Package, RotateCcw, CalendarDays, Eye, FileText, Handshake, Upload, LifeBuoy, Filter, Settings, LogIn, Copy, User, RefreshCw } from 'lucide-react';

const icons = [
 [/cancel|decline|close|reject|dismiss|remove filter/i, X], [/trash|delete|remove/i, Trash2],
 [/pay|checkout|price|fee|fund|refund/i, CreditCard], [/save draft|draft/i, FileText],
 [/save|bookmark/i, Bookmark], [/find|search|explore|browse/i, Search],
 [/request|send|submit|apply/i, Send], [/partner|collab|team/i, Users],
 [/teach|tutor|learn/i, GraduationCap], [/create|post|publish|new|add /i, Plus],
 [/message|chat|contact/i, MessageCircle], [/edit|change/i, Pencil], [/accept|approve|confirm|verify|done/i, Check],
 [/campaign|\bads?\b|sponsor/i, Megaphone], [/history|activity|application|order/i, ClipboardList],
 [/rent|item|wanted|available|borrow/i, Package], [/task|work|job|skill/i, Briefcase],
 [/restore|undo|back/i, RotateCcw], [/book|session|schedule/i, CalendarDays],
 [/show|view|details|preview/i, Eye], [/upload|attach/i, Upload], [/support|help/i, LifeBuoy],
 [/filter|^all$|near/i, Filter], [/settings|preference/i, Settings], [/log in|sign/i, LogIn],
 [/copy/i, Copy], [/profile/i, User], [/refresh|retry|try again/i, RefreshCw], [/offer/i, Handshake],
] as const;
export function ActionIcon({label}:{label:string}) {
  const Icon = icons.find(([re])=>re.test(label))?.[1] || ArrowRight;
  return <Icon size={16} strokeWidth={2.4} aria-hidden="true" className="inline-block align-middle mr-1.5 shrink-0"/>;
}
