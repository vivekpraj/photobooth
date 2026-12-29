import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DualBooth — Peer-to-Peer Photobooth",
  description:
    "Step into a photobooth together from anywhere. Zero server photo storage, synchronized 3-shot strips, 64 custom combinations.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
