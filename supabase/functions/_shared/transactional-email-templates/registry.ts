import type { ComponentType } from 'npm:react@18.3.1'
import { template as esignCompleted } from './esign-completed.tsx'
import { template as factFindSigned } from './fact-find-signed.tsx'
import { template as factFindInvitation } from './fact-find-invitation.tsx'
import { template as factFindReminder } from './fact-find-reminder.tsx'

export interface TemplateEntry {
  component: ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  displayName?: string
  previewData?: Record<string, any>
  /** Fixed recipient — overrides caller-provided recipientEmail when set. */
  to?: string
}

/**
 * Template registry — maps template names to their React Email components.
 * Import and register new templates here after creating them in this directory.
 *
 * Example:
 *   import { template as welcomeTemplate } from './welcome.tsx'
 *   // then add to TEMPLATES: 'welcome': welcomeTemplate
 */
export const TEMPLATES: Record<string, TemplateEntry> = {
  'esign-completed': esignCompleted,
  'fact-find-signed': factFindSigned,
  'fact-find-invitation': factFindInvitation,
  'fact-find-reminder': factFindReminder,
}
