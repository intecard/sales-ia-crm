# Generación propia de las publicaciones de INTECA

El calendario encarga una fotografía fotorrealista por pieza a la estación de INTECA. El CRM monta el flyer o el MP4 de 24 segundos, coloca el logo oficial, el curso y los precios del catálogo, y publica automáticamente en Facebook, Instagram y YouTube. Cada foto nueva se produce en el equipo enlazado y la misma pieza se comparte entre sus destinos. Los guiones de INTEQUITO no se publican sin la producción aprobada.

## Activar en Windows 64 bits (x86)

1. Instala Python 3.10 o superior desde [python.org](https://www.python.org/downloads/windows/) si no está disponible.
2. Abre **Agentes IA Autónomos → Community Manager → Generador local de fotos** y selecciona **Descargar para Windows (disco D:)**. Descomprime y ejecuta **Instalar-INTECA-Fotos.cmd**.
3. El instalador guarda motor, modelo, temporales y fotos aceptadas en **D:\INTECA_Fotos**. El modelo ligero pesa 1,57 GB. No borra el modelo anterior. Recomienda aproximadamente 2 GB de RAM disponible y 2,5 GB de memoria comprometida disponible; si hay menos, espera antes de pedir trabajo.
4. Usa el enlace guardado en el perfil de Windows. Si falta, pega el código del panel en la ventana local. Si el anterior dejó de funcionar, crea uno nuevo y ejecuta **Volver-a-Enlazar.cmd**. No compartas el código.
5. La primera prueba produce **D:\INTECA_Fotos\Fotos\Prueba-Generador.png** sin enviar ni publicar esa foto. Después verifica **Equipo conectado** y **Foto lista**. Al entrar a Windows, el generador se inicia automáticamente si D: está conectado. También se puede iniciar manualmente con **D:\INTECA_Fotos\Iniciar-INTECA-Fotos.cmd**.

## Operación

- El trabajador consulta el CRM por HTTPS, sin puertos entrantes, y prepara el calendario de las próximas 42 horas. La estación debe estar conectada y sin suspender durante la generación. Las piezas ya preparadas no dependen de que la PC permanezca encendida al publicar.
- Solo se publica una pieza cuando llega la foto generada para esa pieza. Si la estación está apagada y aún no hay una foto, la pieza espera dentro de su ventana (dos horas para flyers y 90 minutos para reels y videos) y luego vence. No se reciclan las fotos de reserva anteriores ni se recuperan publicaciones vencidas.
- No se llama a una API de imágenes de pago. Los datos editoriales vienen del catálogo oficial; se conserva la revisión de precios, tema, marca, destino y duplicados.
- Se puede generar una muestra sin conectar al CRM con `py -3 inteca_fotos.py --preview muestra.png`; en Linux/macOS se pueden indicar `--bin` y `--model` explícitamente.
- **Desconectar equipo** invalida su código y conserva el material generado. Para activar otra estación legítima, crea un código nuevo.
- El estudio fotográfico puede generar borradores o aceptar fotos propias para revisión. Esos borradores no alimentan la publicación automática.

El instalador descarga el motor de [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp/releases) y el modelo [Stable Diffusion 1.5 Q4](https://huggingface.co/second-state/stable-diffusion-v1-5-GGUF) (licencia CreativeML Open RAIL-M). Verifica los hashes de los paquetes antes de usarlos.
