# Piloto local: cuatro participantes

La Mac ejecuta Next.js, PostgreSQL y llama.cpp. Cloudflare Quick Tunnel publica únicamente Next.js por HTTPS; PostgreSQL y el modelo escuchan en localhost. No requiere contratar alojamiento. El túnel es temporal: la dirección cambia al reiniciarlo.

## Preparación realizada en esta Mac

- Mistral-7B-Instruct-v0.3 en GGUF Q4_K_M (conversión de bartowski).
- Adaptador rafabelts/mistral-7b-ears-v2 convertido de PEFT LoRA a GGUF F16 con llama.cpp. No se volvió a entrenar ni se fusionó con los pesos base: se activa por solicitud.
- Revisiones, hashes SHA-256 y versión de conversión en `.local/models/manifest.json`.
- Prompt de entrenamiento proporcionado por el investigador en `inference/prompt.txt`, compartido por ambos grupos.
- PostgreSQL 17 en Colima/Docker, base `reqlens_pilot`, puerto **5433**, volumen separado `reqlens-pilot_pilot_postgres_data`.
- Credenciales e invitaciones en `.env.local` (privado, excluido de Git).

## Iniciar una sesión

Desde este directorio, inicia Colima si no está activo:

```sh
colima start --cpu 2 --memory 2
npm run pilot:db
npm run db:migrate
npm run build
```

En una terminal:

```sh
npm run pilot:model
```

Espera al mensaje `model loaded`. En otra terminal:

```sh
npm run pilot:start
```

El segundo comando inicia el túnel, Next.js en `127.0.0.1:3001` y `caffeinate` para evitar el reposo por inactividad. Los cuatro enlaces personales se escriben en **`.local/pilot-links.txt`**. Comparte un enlace distinto con cada estudiante. Conserva abiertas ambas terminales y la tapa de la Mac, con conexión estable y preferiblemente conectada a corriente.

`Ctrl+C` en la segunda terminal cierra interfaz y túnel. En la primera detiene inferencia. PostgreSQL conserva los datos en su volumen; no uses `down -v`.

## Asignación y experiencia

- **A = especializado**, adaptador LoRA 0 con escala 1.
- **B = generalista**, mismo modelo con escala 0.
- Se asigna el grupo al guardar el perfil, con equilibrio y desempate aleatorio; cuatro invitaciones usadas producen exactamente dos A y dos B en la base nueva.
- Cada invitación identifica un único participante: reintentos no crean registros adicionales. No uses esas invitaciones para ensayos técnicos antes de la sesión. Una invitación es personal; no la compartan entre estudiantes.
- El grupo no se muestra en la interfaz ni se acepta desde el cliente. Se conserva en práctica, escenarios y regeneraciones.
- Las solicitudes de inferencia se procesan una por una para limitar memoria. La interfaz consulta el resultado periódicamente, evitando una conexión HTTP larga a través del túnel.
- Los estudiantes pueden recargar la misma pestaña: se recuperan la etapa, identificadores y borrador de esa pestaña. No cambien de navegador, dispositivo o pestaña durante la sesión. Esto no es sincronización entre dispositivos.
- Si se reinicia el servidor en mitad de una generación, el estudiante puede reintentar. Las generaciones ya guardadas se recuperan sin duplicarlas.

## Datos y tiempos

Se conserva el texto original completo, lista editable, salida final, versiones del modelo/adaptador, prompt y parámetros por generación en PostgreSQL. La cola se distingue de la inferencia mediante `queued_at`, `inference_started_at`, `inference_completed_at` y los tiempos reportados por llama.cpp en `generations.model_config`.

Una respuesta vacía, inválida o cortada por el límite de tokens devuelve un error; no se sustituye silenciosamente por texto de demostración. Una generación fallida no se registra como exitosa. Los errores técnicos aparecen en la terminal del servidor; las salidas aceptadas se consultan en la base.

En DBeaver: PostgreSQL, host `127.0.0.1`, puerto `5433`, base `reqlens_pilot`, usuario `reqlens`, contraseña `PILOT_DB_PASSWORD` de `.env.local`.

```sql
SELECT participant_id, study_group FROM participants ORDER BY participant_id;
SELECT * FROM case_evaluation_results;
SELECT generation_id, case_run_id, model_id, original_model_output, model_config
FROM generations ORDER BY generation_started_at;
SELECT * FROM scenario_feedback;
SELECT * FROM final_surveys;
```

Después de la sesión:

```sh
npm run pilot:backup
```

El volcado SQL se guarda en `.local/backups/`. Respalda también `inference/prompt.txt` y `.local/models/manifest.json` junto con los datos del estudio.

## Reproducir los modelos

Instala `llama.cpp`, `cloudflared`, `uv` y la CLI `hf`. Descarga el GGUF `Mistral-7B-Instruct-v0.3-Q4_K_M.gguf` de `bartowski/Mistral-7B-Instruct-v0.3-GGUF` en la revisión `61fd4167fff3ab01ee1cfe0da183fa27a944db48` como `.local/models/mistral-v0.3-Q4_K_M.gguf`.

Descarga `rafabelts/mistral-7b-ears-v2` en revisión `e9592679a57433a6c6b8b4cbb71ab73e7e076ea7` a `.local/models/ears-adapter`. Descarga configuración/tokenizer del base exacto a `.local/models/base-config`. Usa el conversor llama.cpp en commit `0c1e57098bba43ac29e6e3b677cdceebdd22334f`, ubicado en `.local/vendor/llama.cpp`, y un entorno Python 3.12 con sus requisitos de conversión.

```sh
.local/venv/bin/python .local/vendor/llama.cpp/convert_lora_to_gguf.py \
  --base .local/models/base-config --outtype f16 \
  --outfile .local/models/ears-adapter.gguf .local/models/ears-adapter
node scripts/model-manifest.mjs
```

En una instalación nueva sin `.env.local`, `npm run pilot:setup` crea cuatro invitaciones y credenciales aleatorias. Nunca sobrescribe una configuración existente.

Referencias: [LoRA por solicitud en llama.cpp](https://github.com/ggml-org/llama.cpp/tree/master/tools/server), [Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

## Sandbox grupal aislado

`npm run sandbox:setup` prepara la base **reqlens_sandbox** y `.env.sandbox.local` con un código de acceso grupal. `npm run sandbox:start` inicia otra interfaz en localhost:3002 y otro túnel. Su enlace y código están en `.local/sandbox-links.txt`. Cada persona escribe su descripción y todas las generaciones usan el adaptador EARS; el piloto de cuatro participantes permanece separado. Consulta [SANDBOX.md](./SANDBOX.md) para el flujo y el alojamiento con Modal.

Las respuestas quedan en la base de pruebas y comparten el servidor de inferencia de la Mac cuando se usa el modo local. No comparten participantes ni respuestas con `reqlens_pilot` y no se borran automáticamente. Conserva `pilot:start` para los cuatro participantes reales.

Si la red bloquea el puerto 7844 de Cloudflare, puedes probar directamente en la misma Mac con `npm run sandbox:start -- --local`. Los enlaces quedan en `.local/sandbox-local-links.txt`; localhost solo funciona desde esa Mac. Para participantes remotos necesitas una red que permita el túnel.

### Segunda ronda (tres repeticiones)

Las nuevas invitaciones se conservan en `.local/pilot-round2.json` con el código del registro incompleto al que sustituyen. No se eliminan los intentos originales. `PILOT_GROUP_ASSIGNMENTS` fija el grupo para estas invitaciones: P001/B, P003/B y P004/A se repiten con nuevos registros; P002/A ya completó. Para analizar cuatro entregas finales, utiliza la entrega original completada y las tres nuevas; no cuentes los intentos incompletos como participantes adicionales de esa comparación. Las invitaciones anteriores siguen siendo válidas para consultar sus registros.
