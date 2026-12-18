import * as React from 'npm:react@18.3.1'
import { Body, Button, Container, Head, Html, Link, Preview, Section, Text } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'
import { DEFAULT_REMINDERS, LINK_LABEL, SAMPLE, TEST_LINE, TEST_LINK, bodyBlocks, subjectLine, type Values } from '../factFindReminders.ts'

// A reminder or close-off email with the wording staff edit in Settings › Reminders. The link is only ever the href
// of a button or text link — never visible text. It is sent as a test to the signed-in staff member (test: true), by
// the manual per-deal close-off, and by the automatic fact-find timeline for a brokerage that has switched it on.
interface Props { subject?: string; body?: string; firstName?: string; brokerName?: string; link?: string; linkLabel?: string; documents?: string[]; closeDate?: string; test?: boolean; /** Replaces the usual test line (the automatic close-off test says what it is). */ testLine?: string }

const Email = ({ subject = DEFAULT_REMINDERS[0].subject, body = DEFAULT_REMINDERS[0].body, firstName = SAMPLE.first_name, brokerName = SAMPLE.broker_name, link = TEST_LINK, linkLabel = LINK_LABEL, documents, closeDate, test = false, testLine }: Props) => {
  const values: Values = { first_name: firstName, broker_name: brokerName, ...(documents ? { documents_outstanding: documents } : {}), ...(closeDate ? { close_date: closeDate } : {}) }
  return (
    <Html lang="en">
      <Head />
      <Preview>{subjectLine(subject, values)}</Preview>
      <Body style={main}>
        <Container style={container}>
          {test ? <Section style={testBox}><Text style={testText}>{testLine || TEST_LINE}</Text></Section> : null}
          <Text style={brand}>Margin Finance</Text>
          {bodyBlocks(body, values).map((lines, i) => {
            const first = lines[0]?.[0]
            if (first && 'link' in first && first.link === 'button') return <Button key={i} href={link} style={button}>{linkLabel}</Button>
            if (first && 'bullet' in first) return <Text key={i} style={paragraph}>{lines.map((parts, j) => <React.Fragment key={j}>{j ? <br /> : null}• {'bullet' in parts[0] ? parts[0].bullet : ''}</React.Fragment>)}</Text>
            return (
              <Text key={i} style={paragraph}>
                {lines.map((parts, j) => (
                  <React.Fragment key={j}>
                    {j ? <br /> : null}
                    {parts.map((part, k) => 'text' in part ? <React.Fragment key={k}>{part.text}</React.Fragment> : 'link' in part ? <Link key={k} href={link} style={anchor}>{linkLabel}</Link> : null)}
                  </React.Fragment>
                ))}
              </Text>
            )
          })}
        </Container>
      </Body>
    </Html>
  )
}

export const template = {
  component: Email,
  subject: (data: Record<string, unknown>) => String(data.subjectLine || 'Your fact find'),
  displayName: 'Reminder / close-off email (tests, the manual close-off, and automatic fact-find reminders)',
  previewData: { subject: DEFAULT_REMINDERS[0].subject, subjectLine: subjectLine(DEFAULT_REMINDERS[0].subject, SAMPLE), body: DEFAULT_REMINDERS[0].body, firstName: SAMPLE.first_name, brokerName: SAMPLE.broker_name, link: TEST_LINK, test: true },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', color: '#1a1a1a', fontFamily: 'Poppins, Arial, sans-serif' }
const container = { maxWidth: '600px', padding: '32px 24px' }
const brand = { color: '#d72d27', fontSize: '18px', fontWeight: '600' }
const paragraph = { fontSize: '15px', lineHeight: '24px', margin: '0 0 14px' }
const button = { backgroundColor: '#d72d27', color: '#ffffff', padding: '14px 28px', borderRadius: '6px', margin: '4px 0 18px', fontWeight: '600' }
const anchor = { color: '#d72d27' }
const testBox = { border: '1px dashed #d72d27', borderRadius: '6px', padding: '0 14px', margin: '0 0 20px' }
const testText = { fontSize: '13px', color: '#d72d27', fontWeight: '600', margin: '10px 0' }
