# Sandbox grupal de ReqLens

Este modo permite que cada persona escriba una descripción propia, genere requisitos con **Mistral 7B + adaptador EARS**, edite la lista y guarde varias pruebas. No registra perfiles, grupos A/B ni encuestas. Conserva el piloto anterior al usar otra base de datos y `APP_MODE=sandbox`.

## Alcance y cupos

- El acceso usa un código grupal de al menos 20 caracteres. Cada navegador recibe un token privado y recupera su historial desde ese mismo navegador.
- Hay tres generaciones como máximo por prueba. El valor predeterminado es cuatro por acceso de navegador y 120 para todo el sandbox. El código compartido permite crear otro acceso, por lo que el límite por acceso no identifica personas; el contador global sí limita todas las solicitudes. Se guarda en PostgreSQL y no se reinicia al desplegar de nuevo. Una generación despachada consume cupo aunque falle; esto limita el gasto potencial.
- Las descripciones aceptan entre 50 y 10 000 caracteres. Se guardan junto con cada generación y el resultado final.
- Una prueba guardada no se puede editar; se crea una nueva para continuar.

## Ejecutar con la Mac

La instalación local existente usa PostgreSQL en `reqlens_sandbox` y el mismo `llama-server` del piloto. Desde una instalación que ya tenga `.env.local` y la base del piloto disponibles:

```sh
npm run sandbox:setup
npm run sandbox:build
npm run pilot:model
# En otra terminal:
npm run sandbox:start
```

`sandbox:setup` crea o actualiza `.env.sandbox.local` sin borrar el archivo anterior. `sandbox:start` guarda el enlace y el código de acceso en `.local/sandbox-links.txt`. El enlace depende de que la Mac, el modelo y el túnel sigan funcionando. Para una prueba solo en esa Mac, usa `npm run sandbox:start -- --local`.

## Preparar el alojamiento

La aplicación Next.js necesita PostgreSQL accesible desde su alojamiento. Puede utilizar una base Supabase independiente: usa la URL **Transaction pooler** para la app alojada y la conexión directa o **Session pooler** para ejecutar `npm run db:migrate`. La app limita su pool local a una conexión por instancia. Configura TLS en la URL según tu proveedor. Ejecuta la migración antes de abrir el sandbox y después configura la URL de la app. Véase la [guía de conexiones de Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres). Define estas variables **solo en el servidor**:

```dotenv
APP_MODE=sandbox
DATABASE_PROVIDER=postgres
DATABASE_URL=postgresql://...
SANDBOX_ACCESS_CODE=un-codigo-aleatorio-de-al-menos-20-caracteres
SANDBOX_INFERENCE_PROVIDER=modal
SANDBOX_MAX_TOTAL_GENERATIONS=120
SANDBOX_MAX_GENERATIONS_PER_PERSON=4
SANDBOX_MODAL_URL=https://...modal.direct/completion
SANDBOX_MODAL_KEY=wk-...ws-...
SANDBOX_MODAL_SPEND_LIMIT_CONFIRMED=0
```

### PostgreSQL en Supabase

1. Crea un proyecto **Free** dedicado al sandbox en Supabase y guarda su contraseña de base de datos.
2. En **Connect**, copia la URL **Direct**. Si tu red no llega por IPv6, usa **Session pooler** para la migración. Añade `sslmode=require` o una configuración de verificación TLS más estricta.
3. Desde este directorio ejecuta `DATABASE_URL='URL_DE_MIGRACION' npm run db:migrate`. No pegues esa URL en el código ni en un repositorio.
4. En **Connect**, copia después la URL **Transaction pooler** para la variable `DATABASE_URL` de Vercel. El plan gratuito puede pausar el proyecto tras una semana de baja actividad; comprueba que esté activo antes de la sesión grupal.

### Aplicación Next.js en Vercel

Esta carpeta no necesita Git para un primer despliegue: la [CLI de Vercel](https://vercel.com/docs/deployments) puede subirla directamente. `.vercelignore` excluye `.local/`, `data/` y `.env*`, por lo que los pesos y secretos locales no viajan con la app.

```sh
npm install -g vercel
vercel login
vercel link
```

En **Project Settings → Environment Variables** de Vercel, añade las variables del bloque anterior, usando la URL **Transaction pooler** para `DATABASE_URL`. Añade `SANDBOX_MODAL_SPEND_LIMIT_CONFIRMED=0` **solo después** de confirmar el límite en Modal. Selecciona **Production** y ejecuta `vercel --prod` desde la raíz del proyecto. Vercel compila Next.js y aloja tanto la página como `/api/sandbox`; no hace falta un alojamiento adicional para la API. El plan Hobby es para uso personal no comercial y tiene límites de uso y duración de funciones; verifica que corresponda a tu situación antes del despliegue.

La app no hará solicitudes a Modal si falta `SANDBOX_MODAL_SPEND_LIMIT_CONFIRMED=0`. Esa variable es una declaración de verificación, **no modifica la facturación de Modal**.

### Condición para cero cargos de Modal

Antes de subir pesos o ejecutar `modal deploy`, revisa **Settings → Usage & Billing** en tu Workspace de Modal. Configura un **Workspace spend limit de US$0** y confirma en el panel que queda activo. El valor predeterminado no es cero. Si el panel no permite US$0, no despliegues bajo una condición de cero cargos; usa la Mac o una cuenta institucional con controles de gasto equivalentes. Modal exige un método de pago incluso en Starter. El plan incluye crédito mensual para cómputo, pero puede cobrar consumos fuera de ese crédito. Consulta [presupuestos](https://modal.com/docs/guide/budgets), [facturación](https://modal.com/docs/guide/billing) y [precios](https://modal.com/pricing).

El servicio de este repositorio usa GPU propia bajo demanda, **no Model APIs por token**. `min_containers=0` y `scaledown_window=30` apagan los contenedores cuando no hay solicitudes; `max_containers=4` limita cuántas GPU pueden funcionar a la vez. El límite de gasto del Workspace sigue siendo la protección decisiva.

### Cargar el modelo y desplegar el servidor

Con la CLI de Modal instalada y autenticada, y **solo después de verificar el límite de gasto**:

```sh
modal volume create reqlens-models
modal volume put reqlens-models .local/models/mistral-v0.3-Q4_K_M.gguf /mistral-v0.3-Q4_K_M.gguf
modal volume put reqlens-models .local/models/ears-adapter.gguf /ears-adapter.gguf
modal deploy infra/modal_inference.py
```

El servidor está definido en `infra/modal_inference.py`. Usa el modelo base local de 4.1 GB y el adaptador convertido de 40 MB. Obtén la URL asignada por Modal y crea un [Proxy Token](https://modal.com/docs/guide/webhook-proxy-auth); `SANDBOX_MODAL_URL` debe terminar en `/completion` y `SANDBOX_MODAL_KEY` debe ser el valor completo del token para `Authorization: Bearer`. La URL no acepta tráfico público sin el token. Guarda ambos solo en variables del servidor de Next.js. El prompt permanece en `inference/prompt.txt` dentro de la aplicación.

Modal puede responder 503 mientras inicia una GPU o 429 cuando los contenedores están ocupados. La app reintenta durante cuatro minutos y conserva la prueba para volver a intentar si se agota ese tiempo. Antes de compartir con más de 30 personas, haz una generación de prueba y una prueba de carga controlada para medir la espera real.

## Verificación

```sh
npm run typecheck
npm test
npm run sandbox:build
```

La prueba del sandbox simula la respuesta de Modal; no despliega ni cobra recursos de nube.
