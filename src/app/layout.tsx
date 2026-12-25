import "./globals.css";
export const metadata = {
  title: "Atlas · Workspace",
  description: "Your local AI workspace",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
