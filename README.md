# reqlens-evaluacion

Perfil, práctica, tres casos y encuesta final. Los registros locales son nuevos y se guardan en data/. El modelo local permite comparar Mistral base y adaptador EARS por grupo. Para recorrer el flujo sin modelo, configura INFERENCE_PROVIDER=demo.

## Ejecutar

```sh
npm install
# En una instalación nueva, crea .env.local a partir de .env.example.
npm run dev
```

Abre http://127.0.0.1:3003. Para producción local: npm run build y npm start.

La instalación actual incluye dependencias y un enlace local a los modelos de la carpeta original; no se incluyen en Git. Para otra máquina, consulta PILOT.md para descargar y preparar los modelos. El sandbox usa la base independiente reqlens_sandbox en el puerto 5434 durante esta sesión.

Este repositorio parte de una copia del código disponible el 13 de diciembre de 2026; el origen no tenía historial Git. Comparte módulos de dominio con el otro flujo; los comandos de este repositorio fijan APP_MODE=evaluation. No se copiaron datos del estudio, exportaciones ni credenciales originales. .env.local, data/, .local/ y node_modules/ están excluidos de Git.
