<div align="center">
  <img src="assets/brand/streampeek-logo-concept-v2.png" width="150" alt="StreamPeek" />

  # StreamPeek

  **Detecta y guarda streams de vídeo desde tu navegador.**

  [![Licencia MIT](https://img.shields.io/badge/licencia-MIT-f1f1f1?style=flat-square)](LICENSE)
  [![Chrome](https://img.shields.io/badge/Chrome-compatible-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](#instalación)
  [![Safari](https://img.shields.io/badge/Safari-preview-111111?style=flat-square&logo=safari&logoColor=white)](#compatibilidad)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
</div>

---

StreamPeek es una extensión libre y centrada en la privacidad que identifica vídeos HLS y fuentes multimedia de la pestaña actual. Permite elegir la calidad, descargar en MP4 y seguir el progreso sin abrir páginas adicionales.

## Lo esencial

- Detección local de vídeo HLS y fuentes directas.
- Selección de calidad disponible.
- Descarga progresiva en MP4 sin recodificar.
- Pausa, reanudación y recuperación ante cambios de red.
- Elección de carpeta y estilo de icono.
- Sin cuentas, anuncios ni telemetría.
- Rechazo de contenido protegido mediante DRM.

## Instalación

Por ahora StreamPeek se distribuye como versión de desarrollo:

Puedes descargar el ZIP más reciente para Chrome desde la sección **Releases** del repositorio, o compilarlo localmente:

```bash
npm install
npm run build:chrome
```

Abre `chrome://extensions`, activa **Modo desarrollador**, selecciona **Cargar descomprimida** y elige `dist/chrome`.

## Desarrollo

```bash
npm run typecheck
npm test
npm run build:chrome
npm run build:safari
```

Node.js 22 o posterior.

## Compatibilidad

Chrome es la versión principal. El build de Safari sirve para pruebas temporales; la distribución pública en Apple necesita un contenedor Xcode y firma de Apple.

StreamPeek no elimina DRM ni garantiza acceso a fuentes que requieran una sesión, autorización o ubicación determinada. Utilízalo únicamente con contenido que tengas derecho a descargar.

## Privacidad y licencias

StreamPeek procesa la detección y las descargas en el dispositivo. Consulta la [política de privacidad](PRIVACY.md), los [componentes de terceros](THIRD_PARTY_NOTICES.md) y la [licencia MIT](LICENSE).

## Comunidad

Las propuestas y correcciones son bienvenidas. Antes de participar, consulta [CONTRIBUTING.md](CONTRIBUTING.md) y [SECURITY.md](SECURITY.md).

## AnubisReal

[![Instagram](https://img.shields.io/badge/Instagram-@anubisreal-E4405F?style=for-the-badge&logo=instagram&logoColor=white)](https://www.instagram.com/anubisreal/)
[![YouTube](https://img.shields.io/badge/YouTube-@AnubisReal-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://www.youtube.com/@AnubisReal)

<div align="center">
  <sub>Hecho con cuidado, transparencia y respeto por la web.</sub>
</div>
