import './globals.css';

export const metadata = {
  title: 'TrialReminder',
  description: 'Never pay for a forgotten free trial again.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
