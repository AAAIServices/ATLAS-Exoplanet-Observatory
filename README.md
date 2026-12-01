# ATLAS — Explore beyond the visible

Observatorio interactivo de exoplanetas **ficticios**. Proyecto conceptual de portfolio de AAAIServices: no hay cliente ni institución científica detrás, y todos los nombres y cifras son inventados.

## Cómo verlo

Los módulos ES no se cargan desde `file://`, así que hace falta un servidor local (incluido, sin dependencias):

```powershell
node server.mjs
```

Abre http://localhost:5173. No hay paso de compilación.

## Versión pública

La web se publica con GitHub Pages en https://aaaiservices.github.io/ATLAS-Exoplanet-Observatory/. Los recursos usan rutas relativas para funcionar bajo el prefijo del repositorio. Para actualizarla, sube los cambios a la rama `main`; GitHub Pages sirve la raíz de esa rama.

## Derechos de uso

© 2026 AAAIServices. Todos los derechos reservados sobre el diseño, el contenido y el código original de ATLAS. Este repositorio público se ofrece para ver el proyecto; no concede permiso para copiarlo, redistribuirlo, adaptarlo ni publicarlo como propio. Para solicitar autorización, contacta con AAAIServices.

Los componentes de terceros conservan sus propias licencias: Three.js (MIT) y las tipografías Instrument Serif, Inter y JetBrains Mono (OFL).

## Estructura

| Archivo | Qué hace |
|---|---|
| `index.html` | Todo el contenido, semántico y legible sin JavaScript |
| `css/styles.css` | Diseño, tokens de color, responsive, «reducir movimiento», alto contraste |
| `js/main.js` | Elige renderizador, scroll → cámara, explorador, gestos, navegación, avisos |
| `js/scene3d.js` | Escena WebGL (Three.js): planeta procedural, atmósfera, nubes, anillos, órbita, estrellas |
| `js/fallback2d.js` | Versión Canvas 2D con la misma interfaz y los mismos estados |
| `js/compare.js` | Comparador A/B: barras con escala fija y círculos a escala |
| `js/transit.js` | Laboratorio de tránsitos: simulación, curva de luz y modo reto |
| `js/data.js` | Catálogo ficticio (3 planetas) y métricas |
| `vendor/three/` | Three.js r160 (MIT), servido localmente |
| `assets/fonts/` | Instrument Serif, Inter, JetBrains Mono (OFL), solo subconjunto latino |

## Interacciones

- **Portada**: el planeta sigue levemente al puntero (paralaje) y la cámara se acerca en la entrada, que dura menos de un segundo; el texto es usable desde el primer instante.
- **Capas (scroll)**: tres paradas con datos del planeta activo.
  1. *Atmósfera*: el halo crece y se muestran presión y composición.
  2. *Superficie*: se retiran nubes y halo y aparecen curvas de nivel y retícula de 15°.
  3. *Órbita*: la cámara se aleja hasta mostrar la elipse (con su excentricidad) y la estrella en el foco, que es la fuente de luz real de la escena.
- **Explorador**: pestañas (teclado: flechas, Inicio, Fin), botones anterior/siguiente, arrastrar el planeta para girarlo con inercia y deslizar la ficha en móvil. Al cambiar de planeta cambian el modelo, el color ambiental de toda la interfaz y la ficha (con anuncio para lectores de pantalla).
- **Salto hiperespacial**: al cambiar de planeta en el explorador, la cámara entra en hiperespacio: miles de estelas en espacio de cámara, el campo de visión se abre, el cielo se reorienta y un HUD cuenta los años luz recorridos. La duración depende de la distancia real entre sistemas (entre 126 y 359 años luz).
- **Mapa estelar**: la Tierra en el centro, anillos a 50–300 años luz y cada sistema con su línea hasta el plano, para leer la altura. Se gira arrastrando y se elige destino en la lista o en las etiquetas; la ruta se dibuja sobre el mapa con un pulso de luz.
- **Laboratorio de tránsitos**: la estrella se dibuja con oscurecimiento del limbo y el planeta, a escala real, la cruza. La curva de luz se calcula integrando el flujo bloqueado. Los controles cambian el tamaño del planeta, el parámetro de impacto (con b > 1 + k no hay tránsito) y el ruido del telescopio. Cada tránsito se apila y la media reduce el ruido; un indicador de señal/ruido dice si la detección es clara y cuántos tránsitos harían falta. El modo reto oculta los parámetros para que el visitante adivine el planeta y luego explica la deducción (Rp/R★ ≈ √profundidad).
- **Comparar**: dos selectores y un botón para intercambiarlos. Las barras usan un dominio fijo por métrica, así que son comparables entre parejas. Paleta A/B validada para daltonismo; valores siempre en texto, dentro de una tabla real.
- **Barra superior**: «Reducir movimiento» (respeta la preferencia del sistema y se guarda) y «Vista 2D» (alterna el renderizador).

## Realismo visual

- **Planeta**: relieve con normales calculadas en el shader (sin texturas), biomas según humedad y latitud, playas, nieve en cumbres y casquetes polares. Los océanos tienen el brillo del sol y reflejan el cielo en el borde. Las nubes proyectan sombra y el terminador se calienta de color. Orun-4b tiene cráteres y un gran cañón ecuatorial, y Selk-11d tiene bandas turbulentas, una tormenta y anillos con divisiones y con la sombra del planeta.
- **Atmósfera**: se calcula a lo largo de cada rayo de luz: es más densa cerca de la superficie, azul en el lado diurno, rojiza en el terminador y brilla a contraluz.
- **Luz**: el color de la luz depende de la estrella (más anaranjado en la enana K y más rojizo en la enana M), con tone mapping ACES.
- **Espacio**: la Vía Láctea se genera una sola vez al cargar, en una textura HDR, con polvo, franja oscura central y nebulosas tenues. Hay unas 9.000 estrellas con brillo realista (casi todas tenues) y color según su temperatura. Se ven sin parpadeo, como en el espacio, y la estrella principal tiene picos de difracción.

## Rendimiento

- Sin texturas: todo el planeta sale de ruido simplex en el shader. Peso total aproximado: 670 KB de Three.js y 130 KB de fuentes.
- Calidad según dispositivo: en pantallas táctiles o con poca memoria se usan menos octavas de ruido, menos geometría, menos estrellas y una resolución máxima de 1,5×.
- Resolución adaptativa: si los fotogramas superan unos 25 ms, se baja la resolución del render. Si aun así el rendimiento es bajo de forma sostenida, se pasa a 2D y se avisa al visitante.
- Respaldo 2D: si no hay WebGL, si el dispositivo tiene ≤ 2 GB de memoria o ≤ 2 núcleos, o si está activo el ahorro de datos. La esfera se proyecta píxel a píxel en un lienzo de 180–240 px y se escala; funciona a unos 30 fps.
- El bucle se detiene cuando la pestaña está oculta. Si se pierde el contexto WebGL, se pasa a 2D sin recargar.
- Sin analítica, cookies ni peticiones a terceros.
