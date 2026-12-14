import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = process.env.APP_MODE === 'sandbox'
  ? { title: 'ReqLens · Sandbox EARS', description: 'Prueba el modelo especializado para generar requisitos EARS.' }
  : { title: 'ReqLens · Evaluación de investigación', description: 'Estudio sobre inteligencia artificial e ingeniería de requerimientos.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es"><body><a className="skip-link" href="#main-content">Saltar al contenido</a>{children}</body></html>;
}
