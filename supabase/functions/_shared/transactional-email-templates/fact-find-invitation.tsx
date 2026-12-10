import * as React from 'npm:react@18.3.1'
import { Body, Button, Container, Head, Heading, Html, Link, Preview, Text } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

interface Props { firstName?: string; business?: string; link?: string; brokerName?: string; brokerEmail?: string; brokerPhone?: string }

const Email = ({ firstName, business = 'Margin Finance', link = 'https://connect.margin.com.au', brokerName, brokerEmail, brokerPhone }: Props) => (
  <Html lang="en">
    <Head />
    <Preview>Your one personal link to complete your {business} fact find.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>{business}</Text>
        <Heading style={heading}>Your fact find</Heading>
        <Text>Hi {firstName || 'there'},</Text>
        <Text>This is your one personal link to complete your fact find with {business} and upload your ID and documents. It takes most people about 10 minutes and works well on a phone.</Text>
        <Button href={link} style={button}>Start my fact find</Button>
        <Text>Your progress saves automatically, so you can stop at any time and come back with the same link. The link is personal to you, so please don’t forward it.</Text>
        <Text>
          Questions? Contact {brokerName || business}
          {brokerEmail ? <> at <Link href={`mailto:${brokerEmail}`} style={anchor}>{brokerEmail}</Link></> : null}
          {brokerPhone ? <>{brokerEmail ? ' or' : ''} on {brokerPhone}</> : null}.
        </Text>
        <Text style={small}>If the button doesn’t work, copy this link into your browser: {link}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: (data: Record<string, unknown>) => `Your ${data.business || 'Margin Finance'} fact find — one link to get started`,
  displayName: 'Fact find invitation (client)',
  previewData: { firstName: 'Alex', business: 'Margin Finance', link: 'https://connect.margin.com.au/fact-find/example', brokerName: 'Damian Medici', brokerEmail: 'damian@margin.com.au' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', color: '#1a1a1a', fontFamily: 'Poppins, Arial, sans-serif' }
const container = { maxWidth: '600px', padding: '32px 24px' }
const brand = { color: '#d72d27', fontSize: '18px', fontWeight: '600' }
const heading = { fontSize: '24px' }
const button = { backgroundColor: '#d72d27', color: '#ffffff', padding: '14px 28px', borderRadius: '6px', margin: '8px 0 16px' }
const anchor = { color: '#d72d27' }
const small = { color: '#6b6b6b', fontSize: '12px', wordBreak: 'break-all' as const }
