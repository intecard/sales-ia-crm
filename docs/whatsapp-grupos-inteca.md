# Grupos de WhatsApp dirigidos desde INTECA

## Habilitar

1. Confirmar «Cuenta comercial oficial» (OBA) en WhatsApp Manager → Números de teléfono → Perfil, para el número comercial existente. También se puede escribir `estado grupos` al agente desde el WhatsApp de Dirección. El estado de verificación empresarial de Meta no sustituye la OBA del número. No desconectar ni cambiar el número para hacerlo.
2. Aplicar la migración versionada de grupos. Las tablas son accesibles solo por el backend.
3. En la app de Meta que recibe el webhook firmado de WhatsApp del CRM, suscribir `group_lifecycle_update`, `group_participants_update`, `group_settings_update` y `group_status_update`. Mantener `messages` y las suscripciones existentes. Comprobar que la app esté suscrita a la cuenta de mensajería.
4. Activar `WHATSAPP_GROUPS_ENABLED=true`. Los comandos de Director requieren firma del webhook, la línea personal autorizada y la configuración de dueño existente.
5. Opcional: aprobar en Meta una plantilla de **marketing para grupos** con dos parámetros de cuerpo posicionales: nombre del curso o taller, y texto del aviso. Configurar `WHATSAPP_GROUP_NOTICE_TEMPLATE_NAME` y su idioma. Sin esta plantilla, los avisos salen como texto solo mientras esté abierta la ventana de servicio; de lo contrario se quedan en espera hasta 24 horas después de su hora programada. Los avisos pueden generar cargos de Meta por destinatario.

## Operación privada desde el WhatsApp del director

- `estado grupos`: confirma el estado OBA y el módulo.
- `crear grupo Taller Ley 87-01 y PDSS`: solicita un grupo nuevo. Al confirmarlo Meta, el agente envía el enlace al WhatsApp del director. El director debe tocarlo y solicitar unirse. Si no le llegó, puede pedir `enlace grupo CÓDIGO`.
- `grupos`: muestra códigos y estados. El director debe entrar antes de que el CRM envíe enlaces a interesados o avisos al grupo.
- El interesado puede escribir `grupos inteca` en privado para ver los grupos abiertos. Escribe `Quiero unirme al grupo CÓDIGO` y recibe el enlace. El grupo exige aprobación; el agente solo aprueba peticiones de la persona autorizada de Dirección o de quien solicitó su propia invitación. No importa chats existentes. Meta aplica el límite de 8 participantes por grupo.
- `publicar aviso ABCD1234 | Texto exacto`: pone un aviso en cola para ese grupo.
- `programar aviso ABCD1234 | 2026-12-30 18:00 | Texto exacto`: agenda un aviso en hora dominicana, hasta 30 días.
- `avisos grupo ABCD1234` muestra el estado; `cancelar aviso ABCD1234` cancela un aviso pendiente usando el código de ese aviso.
- El CRM registra aceptaciones y estados que informan los webhooks. Un estado de entrega no afirma que todos lo recibieron. Una respuesta incierta de Meta no se reenvía automáticamente. Si Meta no confirma una creación, revisar el estado antes de repetir.

Fuentes: [Groups API](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/), [envío de mensajes](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/groups-messaging/), [OBA](https://developers.facebook.com/documentation/business-messaging/whatsapp/official-business-accounts/) y [precios de grupos](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/pricing/).
