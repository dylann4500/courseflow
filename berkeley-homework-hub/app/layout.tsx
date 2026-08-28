import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { siteUrl } from '../lib/site-url';
import './globals.css';
import './onboarding.css';
import './dashboard-ui.css';
import './appearance.css';
import ThemeBootstrap from './theme-bootstrap';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: 'Courseflow — Berkeley assignments, all in one place',
  description: 'A calm, unified view of assignments and updates across your Berkeley courses.',
  openGraph: {
    title: 'Courseflow',
    description: 'Berkeley assignments, all in one place.',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Courseflow — Berkeley assignments, all in one place.' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Courseflow',
    description: 'Berkeley assignments, all in one place.',
    images: ['/og.png'],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <ThemeBootstrap />
        {children}
      </body>
    </html>
  );
}
