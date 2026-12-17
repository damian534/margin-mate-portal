import * as React from 'npm:react@18.3.1'
import { Body, Button, Container, Head, Html, Link, Preview, Section, Text } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'
import { DEFAULT_REMINDERS, LINK_LABEL, SAMPLE, TEST_LINE, TEST_LINK, bodyBlocks, subjectLine } from '../factFindReminders.ts'

// A fact find reminder with the wording staff edit in Settings. The link is only ever the href of a button or text
// link — never visible text. Today this is sent only as a test to the signed-in staff member (test: true).
interface Props { subject?: string; body?: string; firstName?: string; brokerName?: string; link?: string; test?: boolean }

const Email = ({ subject = DEFAULT_REMINDERS[0].subject, body = DEFAULT_REMINDERS[0].body, firstName = SAMPLE.first_name, brokerName = SAMPLE.broker_name, link = TEST_LINK, test = false }: Props) => {
  const values = { first_name: firstName, broker_name: brokerName }
  return (
    <Html lang="en">
      <Head />
      <Preview>{subjectLine(subject, values)}</Preview>
      <Body style={main}>
        <Container style={container}>
          {test ? <Section style={testBox}><Text style={testText}>{TEST_LINE}</Text></Section> : null}
          <Text style={brand}>Margin Finance</Text>
          {bodyBlocks(body, values).map((lines, i) => {
            const first = lines[0]?.[0]
            if (first && 'link' in first && first.link === 'button') return <Button key={i} href={link} style={button}>{LINK_LABEL}</Button>
            return (
              <Text key={i} style={paragraph}>
                {lines.map((parts, j) => (
                  <React.Fragment key={j}>
                    {j ? <br /> : null}
                    {parts.map((part, k) => 'text' in part ? <React.Fragment key={k}>{part.text}</React.Fragment> : <Link key={k} href={link} style={anchor}>{LINK_LABEL}</Link>)}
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
  displayName: 'Fact find reminder (test only — not sent to clients)',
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
