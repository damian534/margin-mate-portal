import * as React from 'npm:react@18.3.1'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

interface Props { brokerName?: string; clientName?: string; dealName?: string; signedAt?: string; progress?: string; url?: string }

const Email = ({ brokerName, clientName = 'Your client', dealName, signedAt, progress, url = 'https://connect.margin.com.au/fact-find' }: Props) => (
  <Html lang="en">
    <Head />
    <Preview>{clientName} has completed their fact find.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>Margin Connect</Text>
        <Heading style={heading}>Fact find completed — awaiting review</Heading>
        <Text>Hi {brokerName || 'there'},</Text>
        <Text><strong>{clientName}</strong> has completed and submitted their fact find{dealName && dealName !== clientName ? <> on the <strong>{dealName}</strong> deal</> : null}.</Text>
        {signedAt ? <Text>Submitted: {signedAt}</Text> : null}
        {progress ? <Text>{progress}</Text> : null}
        <Text>Their answers are locked and a PDF pack of them is ready to download in Connect. Next: review it and follow the Next steps checklist on the fact find. The client is not asked for any documents until you send a request.</Text>
        <Button href={url} style={button}>Open Fact Find in Connect</Button>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: (data: Record<string, unknown>) => `Fact find completed — ${data.clientName || 'your client'}`,
  displayName: 'Fact find completed (broker alert)',
  previewData: { brokerName: 'Damian', clientName: 'Alex Smith', dealName: 'Alex Smith', signedAt: '11 Dec 2026, 10:30 am (Sydney time)', progress: '1 of 2 applicants completed.' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', color: '#1a1a1a', fontFamily: 'Poppins, Arial, sans-serif' }
const container = { maxWidth: '600px', padding: '32px 24px' }
const brand = { color: '#d72d27', fontSize: '18px', fontWeight: '600' }
const heading = { fontSize: '24px' }
const button = { backgroundColor: '#d72d27', color: '#ffffff', padding: '12px 24px', borderRadius: '6px', marginTop: '16px' }
