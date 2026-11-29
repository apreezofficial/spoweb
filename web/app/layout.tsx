import type { Metadata } from 'next';
import './globals.css';
import AutchatChat from './AutchatChat';

export const metadata: Metadata = {
  title: 'spoweb',
  description: 'Live Spotify now-playing for your website. One API key, one component.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <AutchatChat />
      </body>
    </html>
  );
}
