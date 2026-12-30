// Ayuda en frases cortas: qué tocar para cada cosa. Primero lo que tranquiliza.
import { h } from './util.js';

export function helpTab(body, toLibrary) {
  const box = h('div', { class: 'scroll fillrows settings help' });
  body.appendChild(box);
  const sec = (t, ...lines) => box.appendChild(h('div', { class: 'sec' }, h('h2', { text: t }), ...lines.filter(Boolean).map((l) => h('p', { text: l }))));

  sec('Tranquilidad',
    'Nada se borra sin preguntarte antes.',
    'Si no sabes dónde estás, pulsa «Volver», arriba a la izquierda, y vuelves a la pantalla anterior.');
  if (__WEB__) {
    sec('Añadir partituras',
      '1. Descarga los PDFs en el iPad. Por ejemplo, desde Drive: abre la partitura y pulsa Descargar.',
      '2. En «Partituras», pulsa «Añadir partituras».',
      '3. Busca la carpeta «Descargas» y toca la partitura. Para añadir varias a la vez, pulsa antes «Seleccionar», márcalas y pulsa «Abrir».');
  } else {
    sec('Añadir partituras',
      '1. Enciende el ordenador y pon en marcha Atril en él.',
      '2. En «Partituras», pulsa «Importar desde el PC» y escribe el código de 6 cifras que sale en el ordenador.',
      '3. Marca las partituras y pulsa «Importar».');
  }
  sec('Leer y pasar página',
    'Toca una partitura para abrirla.',
    'Toca en la parte derecha de la página para pasar a la siguiente, y en la parte izquierda para volver a la anterior.',
    'Toca en el centro para ver los botones de arriba. Se esconden solos al cabo de unos segundos. Con un pedal también se pasa página.',
    'Con «Media página» (se pone en «Opciones», en «Más» de la partitura o, en un concierto, tocando en el centro), al pasar cambia primero solo la mitad de arriba: así ves el final de lo que tocas y el principio de lo que viene. Al pasar otra vez sale la página siguiente entera.',
    'Con los botones a la vista, abajo sale una barra: desliza el dedo por ella y verás qué página es; al soltar, va a esa página.',
    __WEB__ ? 'Las partituras escaneadas muy grandes tardan un poco en cada página la primera vez. Mientras lees, Atril va preparando las siguientes y las guarda: las páginas ya vistas o preparadas salen al momento.' : null,
    'Para ampliar, separa dos dedos sobre la partitura. Con la página ampliada, arrastra un dedo para moverte por ella. Al pasar página vuelve a su tamaño.');
  sec('Volver a la lista',
    'Toca en el centro de la página y pulsa «Volver», arriba a la izquierda.');
  sec('Escribir en la partitura',
    'Con la partitura abierta, toca en el centro y pulsa «Anotar».',
    'Elige Lápiz, Resaltar o Texto y escribe con el dedo o con el lápiz. Si te equivocas, pulsa «Deshacer».',
    'Cuando acabes, pulsa «Listo». Se guarda solo.');
  sec('Escuchar la partitura',
    'Con la partitura abierta, toca en el centro, pulsa «Más» y luego «Escuchar la partitura». La primera vez Atril lee las notas del PDF; tarda unos segundos.',
    'Pulsa «Tocar». Para oír solo tu voz, pulsa «Solo» junto a su nombre; para quitar o poner una voz, pulsa su nombre. «Todas» las vuelve a poner.',
    'Con «−» y «+» de «Velocidad» va más despacio o más deprisa. Empieza con la velocidad que marca la partitura.',
    '«Metrónomo» añade un toque muy suave en cada tiempo del compás. Si quitas todas las voces, suena solo el metrónomo.',
    'Para repasar un trozo, elige el compás en «Empezar en el compás». «Paso a paso» toca un solo compás y se para en el siguiente; «Repetir el compás» lo toca una y otra vez.',
    'Respeta las repeticiones (también D.C., D.S., Fine y Coda), los tresillos y la expresión de la partitura: matices (p, f…), calderones y «rit.». Si quieres ensayar siempre igual, desactiva el botón «Expresión».',
    'Funciona muy bien con partituras hechas con un programa de música (MuseScore, Finale, Sibelius…). Las escaneadas también se pueden escuchar, pero pueden tener notas equivocadas: lo avisa encima de la velocidad. Tarda un poco más (unos segundos por página).');
  sec('Dar los tonos',
    'Con la partitura abierta, toca en el centro, pulsa «Más» y luego «Dar los tonos» (en un concierto, «Tonos» arriba). Atril busca la nota con la que entra cada voz y las da de la más grave a la más aguda, con sonido de diapasón.',
    'Las notas quedan marcadas en la partitura: compruébalas de un vistazo. Si alguna no se lee clara, te lo avisa.',
    'Toca una nota para oírla sola. Con «−» y «+» la corriges de medio en medio tono; «Añadir nota» pone la que falte. Lo que corrijas se queda guardado con la obra.',
    'Las voces que entran más tarde salen en gris y no se dan; para darlas, tócalas y pulsa «Darla».');
  if (__WEB__) sec('Afinador',
    'Con la partitura abierta, toca en el centro, pulsa «Más» y luego «Afinador». La primera vez el iPad pide permiso para usar el micrófono.',
    'Canta o toca una nota: sale su nombre en grande y una bolita. Si la bolita está en el centro y se pone verde, estás afinado; si está a la derecha, vas alto (baja); a la izquierda, vas bajo (sube).',
    '«Dar la nota» suena como un diapasón: al abrir es el La, y con «−» y «+» eliges otra.',
    '«La de referencia» es la afinación general. Lo normal es 440 Hz; si la cambias, se mueven con ella todas las notas. «Restablecer 440» la deja como estaba.');
  sec('Ensayos',
    'En «Ensayos» puedes hacer una carpeta por cada coral o grupo y meter en ella sus obras. Una misma partitura puede estar en varios ensayos sin ocupar más espacio.',
    'Para meter una partitura, en «Partituras» pulsa «Más» en ella y luego «Añadir a un ensayo». O entra en el ensayo y pulsa «Añadir obras».',
    'Lo que anotes con la partitura abierta desde un ensayo se queda solo en ese ensayo. Así, cada director puede tener sus marcas.',
    'Si la misma partitura está en otro ensayo, puedes traer sus anotaciones: dentro del ensayo pulsa «Más» en la obra y luego «Copiar anotaciones de otro ensayo».',
    'En «Cambiar nombre y datos» puedes apuntar el día del ensayo, el lugar, el director, tu voz y cualquier otro dato con «Añadir otro dato».',
    'Al terminar una obra, Atril pasa sola a la siguiente del ensayo. «Otra obra» salta a cualquiera de ellas.');
  sec('Conciertos',
    'En «Conciertos» puedes juntar las obras de un concierto en su orden.',
    'Pulsa «Tocar» y, al terminar cada obra, Atril pasa sola a la siguiente.',
    'Para empezar por una obra del medio, entra en el concierto y pulsa «Empezar aquí» en esa obra.',
    'Mientras tocas, toca en el centro de la página: «Otra obra» salta a otra obra y «Ir a página» a una página de la obra que estás tocando.');
  sec('Copia de seguridad',
    'Si el iPad se queda sin espacio, puede borrar los datos de Atril. Por eso conviene guardar una copia de vez en cuando y siempre antes de un concierto.',
    __WEB__ ? 'Ve a «Opciones» y pulsa «Guardar copia en el iPad». Guarda carpetas, ensayos, conciertos y anotaciones, pero no los PDFs: no los borres de Drive.'
      : 'Ve a «Opciones» y pulsa «Copia completa al PC» con el ordenador encendido.');
  sec('Que ocupen menos',
    'Las partituras escaneadas ocupan mucho. En «Más» de una partitura, «Reducir tamaño» la pasa a blanco y negro: suele quedar en la décima parte y antes de cambiarla te enseña cómo se verá.',
    'Para reducirlas todas de una vez: «Opciones», «Mostrar más opciones», «Reducir las escaneadas». Las hechas con un programa de música no se tocan: ya ocupan poco.');
  sec('Si algo no va bien',
    'Cierra Atril y vuelve a abrirla desde su icono. Tus partituras y anotaciones no se pierden.');
  box.appendChild(h('div', { class: 'tools' }, h('button', { class: 'main', click: toLibrary }, 'Volver a mis partituras')));
}
