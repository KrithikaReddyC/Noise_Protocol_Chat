import './i18n.css';
import React, { createContext, useContext, useEffect, useState } from 'react';
const dictionaries = {
  es: {
    Rooms: 'Salas',
    Messages: 'Mensajes',
    Search: 'Buscar',
    Settings: 'Configuración',
    Help: 'Ayuda',
    'Sign out': 'Cerrar sesión',
    'Create room': 'Crear sala',
    'Send message': 'Enviar mensaje',
    Message: 'Mensaje',
    Cancel: 'Cancelar',
    Save: 'Guardar',
    Close: 'Cerrar',
    Profile: 'Perfil',
    Language: 'Idioma',
    'Shared decisions': 'Decisiones compartidas',
    'New decision': 'Nueva decisión',
    Title: 'Título',
    Assignee: 'Responsable',
    'Due date': 'Fecha límite',
    Status: 'Estado',
    Open: 'Pendiente',
    'In progress': 'En curso',
    Done: 'Hecho',
    Unassigned: 'Sin asignar',
    'Save decision': 'Guardar decisión',
    Delete: 'Eliminar',
    'View original message': 'Ver mensaje original',
    'No decisions yet': 'Aún no hay decisiones',
    'Accessible reader': 'Lector accesible',
    'Previous message': 'Mensaje anterior',
    'Next message': 'Mensaje siguiente',
    'Line spacing': 'Interlineado',
    'Word spacing': 'Espaciado de palabras',
    'Read aloud': 'Leer en voz alta',
    'Stop reading': 'Detener lectura',
    'Local voice': 'Voz local',
    'Message journey': 'Recorrido del mensaje',
    Refresh: 'Actualizar',
    'Create decision': 'Crear decisión',
    Saved: 'Guardado',
    'Saved messages': 'Mensajes guardados',
    'About Noise': 'Acerca de Noise',
    'Keyboard shortcuts': 'Atajos de teclado',
    Username: 'Nombre de usuario',
    Password: 'Contraseña',
    'Sign in': 'Iniciar sesión',
    'Create account': 'Crear cuenta',
    'Display name': 'Nombre visible',
    Email: 'Correo electrónico',
    'Room name': 'Nombre de sala',
    Description: 'Descripción',
    'Invite people': 'Invitar personas',
    'Join room': 'Unirse a la sala',
    'Leave room': 'Salir de la sala',
    Notifications: 'Notificaciones',
    Appearance: 'Apariencia',
    Theme: 'Tema',
    Dark: 'Oscuro',
    Light: 'Claro',
    System: 'Sistema',
    Send: 'Enviar',
    Reply: 'Responder',
    'Edit message': 'Editar mensaje',
    'Delete message': 'Eliminar mensaje',
    'Message details': 'Detalles del mensaje',
    'Copy message text': 'Copiar texto del mensaje',
    'Copy message link': 'Copiar enlace del mensaje',
    'Save message': 'Guardar mensaje',
    'Add reaction': 'Añadir reacción',
  },
  hi: {
    Rooms: 'कमरे',
    Messages: 'संदेश',
    Search: 'खोजें',
    Settings: 'सेटिंग्स',
    Help: 'सहायता',
    'Sign out': 'साइन आउट',
    'Create room': 'कमरा बनाएँ',
    'Send message': 'संदेश भेजें',
    Message: 'संदेश',
    Cancel: 'रद्द करें',
    Save: 'सहेजें',
    Close: 'बंद करें',
    Profile: 'प्रोफ़ाइल',
    Language: 'भाषा',
    'Shared decisions': 'साझा निर्णय',
    'New decision': 'नया निर्णय',
    Title: 'शीर्षक',
    Assignee: 'ज़िम्मेदार सदस्य',
    'Due date': 'नियत तारीख',
    Status: 'स्थिति',
    Open: 'खुला',
    'In progress': 'प्रगति में',
    Done: 'पूर्ण',
    Unassigned: 'किसी को नहीं',
    'Save decision': 'निर्णय सहेजें',
    Delete: 'हटाएँ',
    'View original message': 'मूल संदेश देखें',
    'No decisions yet': 'अभी कोई निर्णय नहीं',
    'Accessible reader': 'सुलभ पाठक',
    'Previous message': 'पिछला संदेश',
    'Next message': 'अगला संदेश',
    'Line spacing': 'पंक्ति अंतर',
    'Word spacing': 'शब्द अंतर',
    'Read aloud': 'ज़ोर से पढ़ें',
    'Stop reading': 'पढ़ना रोकें',
    'Local voice': 'स्थानीय आवाज़',
    'Message journey': 'संदेश की यात्रा',
    Refresh: 'ताज़ा करें',
    'Create decision': 'निर्णय बनाएँ',
    Saved: 'सहेजे गए',
    'Saved messages': 'सहेजे गए संदेश',
    'About Noise': 'Noise के बारे में',
    'Keyboard shortcuts': 'कीबोर्ड शॉर्टकट',
    Username: 'उपयोगकर्ता नाम',
    Password: 'पासवर्ड',
    'Sign in': 'साइन इन',
    'Create account': 'खाता बनाएँ',
    'Display name': 'प्रदर्शित नाम',
    Email: 'ईमेल',
    'Room name': 'कमरे का नाम',
    Description: 'विवरण',
    'Invite people': 'सदस्यों को आमंत्रित करें',
    'Join room': 'कमरे से जुड़ें',
    'Leave room': 'कमरा छोड़ें',
    Notifications: 'सूचनाएँ',
    Appearance: 'रूप',
    Theme: 'थीम',
    Dark: 'गहरा',
    Light: 'हल्का',
    System: 'सिस्टम',
    Send: 'भेजें',
    Reply: 'जवाब दें',
    'Edit message': 'संदेश संपादित करें',
    'Delete message': 'संदेश हटाएँ',
    'Message details': 'संदेश विवरण',
    'Copy message text': 'संदेश कॉपी करें',
    'Copy message link': 'संदेश लिंक कॉपी करें',
    'Save message': 'संदेश सहेजें',
    'Add reaction': 'प्रतिक्रिया जोड़ें',
  },
  ar: {
    Rooms: 'الغرف',
    Messages: 'الرسائل',
    Search: 'بحث',
    Settings: 'الإعدادات',
    Help: 'مساعدة',
    'Sign out': 'تسجيل الخروج',
    'Create room': 'إنشاء غرفة',
    'Send message': 'إرسال رسالة',
    Message: 'رسالة',
    Cancel: 'إلغاء',
    Save: 'حفظ',
    Close: 'إغلاق',
    Profile: 'الملف الشخصي',
    Language: 'اللغة',
    'Shared decisions': 'القرارات المشتركة',
    'New decision': 'قرار جديد',
    Title: 'العنوان',
    Assignee: 'المسؤول',
    'Due date': 'تاريخ الاستحقاق',
    Status: 'الحالة',
    Open: 'مفتوح',
    'In progress': 'قيد التنفيذ',
    Done: 'مكتمل',
    Unassigned: 'بلا مسؤول',
    'Save decision': 'حفظ القرار',
    Delete: 'حذف',
    'View original message': 'عرض الرسالة الأصلية',
    'No decisions yet': 'لا توجد قرارات بعد',
    'Accessible reader': 'القارئ الميسر',
    'Previous message': 'الرسالة السابقة',
    'Next message': 'الرسالة التالية',
    'Line spacing': 'تباعد الأسطر',
    'Word spacing': 'تباعد الكلمات',
    'Read aloud': 'القراءة بصوت عالٍ',
    'Stop reading': 'إيقاف القراءة',
    'Local voice': 'صوت محلي',
    'Message journey': 'رحلة الرسالة',
    Refresh: 'تحديث',
    'Create decision': 'إنشاء قرار',
    Saved: 'المحفوظات',
    'Saved messages': 'الرسائل المحفوظة',
    'About Noise': 'حول Noise',
    'Keyboard shortcuts': 'اختصارات لوحة المفاتيح',
    Username: 'اسم المستخدم',
    Password: 'كلمة المرور',
    'Sign in': 'تسجيل الدخول',
    'Create account': 'إنشاء حساب',
    'Display name': 'الاسم الظاهر',
    Email: 'البريد الإلكتروني',
    'Room name': 'اسم الغرفة',
    Description: 'الوصف',
    'Invite people': 'دعوة أشخاص',
    'Join room': 'الانضمام للغرفة',
    'Leave room': 'مغادرة الغرفة',
    Notifications: 'الإشعارات',
    Appearance: 'المظهر',
    Theme: 'السمة',
    Dark: 'داكن',
    Light: 'فاتح',
    System: 'النظام',
    Send: 'إرسال',
    Reply: 'رد',
    'Edit message': 'تعديل الرسالة',
    'Delete message': 'حذف الرسالة',
    'Message details': 'تفاصيل الرسالة',
    'Copy message text': 'نسخ نص الرسالة',
    'Copy message link': 'نسخ رابط الرسالة',
    'Save message': 'حفظ الرسالة',
    'Add reaction': 'إضافة تفاعل',
  },
};

const extraTranslations = {
  Edit: ['Editar', 'संपादित करें', 'تعديل'],
  'Use previous and next to read loaded messages. Read aloud uses only a local device voice.': [
    'Use anterior y siguiente para leer los mensajes cargados. La lectura usa solo una voz local.',
    'लोड किए गए संदेशों के लिए पिछला और अगला चुनें। केवल स्थानीय आवाज़ से पढ़ा जाता है।',
    'استخدم السابق والتالي لقراءة الرسائل المحملة. تستخدم القراءة صوتاً محلياً فقط.',
  ],
  'No readable messages loaded': [
    'No hay mensajes legibles cargados',
    'कोई पढ़ने योग्य संदेश लोड नहीं हुआ',
    'لا توجد رسائل قابلة للقراءة',
  ],
  'Automatic local voice': ['Voz local automática', 'स्वचालित स्थानीय आवाज़', 'صوت محلي تلقائي'],
  'No local voice is available. You can still read every message here.': [
    'No hay voz local disponible. Puede leer todos los mensajes aquí.',
    'स्थानीय आवाज़ उपलब्ध नहीं है। आप यहाँ सभी संदेश पढ़ सकते हैं।',
    'لا يتوفر صوت محلي. لا يزال بإمكانك قراءة كل رسالة هنا.',
  ],
  'Observed events only. Other members’ device timings are not available.': [
    'Solo eventos observados. Los tiempos de otros dispositivos no están disponibles.',
    'केवल देखी गई घटनाएँ। अन्य सदस्यों के उपकरण का समय उपलब्ध नहीं है।',
    'الأحداث المرصودة فقط. لا تتوفر توقيتات أجهزة الأعضاء الآخرين.',
  ],
  'Server observations': ['Observaciones del servidor', 'सर्वर पर देखी गई घटनाएँ', 'أحداث الخادم'],
  'This browser': ['Este navegador', 'यह ब्राउज़र', 'هذا المتصفح'],
  'No observations available': [
    'No hay observaciones disponibles',
    'कोई घटना उपलब्ध नहीं',
    'لا توجد أحداث متاحة',
  ],
  'Time unavailable': ['Hora no disponible', 'समय उपलब्ध नहीं', 'الوقت غير متاح'],
  'Loading…': ['Cargando…', 'लोड हो रहा है…', 'جار التحميل…'],
  server_received: ['Recibido por el servidor', 'सर्वर पर प्राप्त', 'استلمها الخادم'],
  noise_acknowledged: ['Confirmado por Noise', 'Noise द्वारा पुष्टि', 'أكدها Noise'],
  database_committed: [
    'Guardado en la base de datos',
    'डेटाबेस में सहेजा गया',
    'حُفظت في قاعدة البيانات',
  ],
  browser_decrypted: [
    'Descifrado en el navegador (informe del dispositivo)',
    'ब्राउज़र में डिक्रिप्ट (उपकरण की रिपोर्ट)',
    'فُك التشفير في المتصفح (تقرير الجهاز)',
  ],
  'Close dialog': ['Cerrar diálogo', 'संवाद बंद करें', 'إغلاق الحوار'],
  'Try again': ['Intentar de nuevo', 'फिर कोशिश करें', 'حاول مجدداً'],
  'Welcome back': ['Bienvenido de nuevo', 'वापसी पर स्वागत है', 'مرحباً بعودتك'],
  Continue: ['Continuar', 'जारी रखें', 'متابعة'],
  'Private room': ['Sala privada', 'निजी कमरा', 'غرفة خاصة'],
  'Public room': ['Sala pública', 'सार्वजनिक कमरा', 'غرفة عامة'],
  Copy: ['Copiar', 'कॉपी करें', 'نسخ'],
  Copied: ['Copiado', 'कॉपी किया गया', 'تم النسخ'],
};
for (const [key, values] of Object.entries(extraTranslations))
  ['es', 'hi', 'ar'].forEach((locale, index) => {
    dictionaries[locale][key] = values[index];
  });
export function Translate({ text }) {
  const { t } = useI18n();
  return t(text);
}

const primaryTranslations = {
  Workspace: ['Espacio de trabajo', 'कार्यस्थल', 'مساحة العمل'],
  'Your rooms': ['Tus salas', 'आपके कमरे', 'غرفك'],
  'Shared files': ['Archivos compartidos', 'साझा फ़ाइलें', 'الملفات المشتركة'],
  Files: ['Archivos', 'फ़ाइलें', 'الملفات'],
  'Search messages': ['Buscar mensajes', 'संदेश खोजें', 'بحث في الرسائل'],
  'Search shared files': [
    'Buscar archivos compartidos',
    'साझा फ़ाइलें खोजें',
    'بحث في الملفات المشتركة',
  ],
  'Filter by room': ['Filtrar por sala', 'कमरे से छाँटें', 'تصفية حسب الغرفة'],
  'All my rooms': ['Todas mis salas', 'मेरे सभी कमरे', 'كل غرفي'],
  'Sort files': ['Ordenar archivos', 'फ़ाइलें क्रमबद्ध करें', 'ترتيب الملفات'],
  'Newest first': ['Más recientes primero', 'सबसे नए पहले', 'الأحدث أولاً'],
  'Name A–Z': ['Nombre A–Z', 'नाम के अनुसार', 'الاسم أبجدياً'],
  'Largest first': ['Más grandes primero', 'सबसे बड़े पहले', 'الأكبر أولاً'],
  File: ['Archivo', 'फ़ाइल', 'ملف'],
  Room: ['Sala', 'कमरा', 'غرفة'],
  'Shared by': ['Compartido por', 'साझा करने वाला', 'مشاركة بواسطة'],
  Date: ['Fecha', 'तारीख', 'التاريخ'],
  Download: ['Descargar', 'डाउनलोड', 'تنزيل'],
  'Keep editing': ['Seguir editando', 'संपादन जारी रखें', 'متابعة التعديل'],
  'Discard draft': ['Descartar borrador', 'ड्राफ़्ट छोड़ें', 'تجاهل المسودة'],
  'Who can join?': ['¿Quién puede unirse?', 'कौन जुड़ सकता है?', 'من يمكنه الانضمام؟'],
  'Not now': ['Ahora no', 'अभी नहीं', 'ليس الآن'],
  'Stay in room': ['Permanecer en la sala', 'कमरे में रहें', 'البقاء في الغرفة'],
  'Invitation link': ['Enlace de invitación', 'आमंत्रण लिंक', 'رابط الدعوة'],
  'People in this room': ['Personas en esta sala', 'इस कमरे के सदस्य', 'الأشخاص في هذه الغرفة'],
  'Loading members…': ['Cargando miembros…', 'सदस्य लोड हो रहे हैं…', 'جار تحميل الأعضاء…'],
  'Discard edits': ['Descartar cambios', 'बदलाव छोड़ें', 'تجاهل التعديلات'],
  'Save changes': ['Guardar cambios', 'बदलाव सहेजें', 'حفظ التغييرات'],
  'Keep message': ['Conservar mensaje', 'संदेश रखें', 'الاحتفاظ بالرسالة'],
  'No earlier versions are available.': [
    'No hay versiones anteriores disponibles.',
    'कोई पुराना संस्करण उपलब्ध नहीं है।',
    'لا تتوفر إصدارات سابقة.',
  ],
  'CURRENT VERSION': ['VERSIÓN ACTUAL', 'वर्तमान संस्करण', 'الإصدار الحالي'],
  From: ['De', 'प्रेषक', 'من'],
  Sent: ['Enviado', 'भेजा गया', 'أُرسلت'],
  Transport: ['Transporte', 'परिवहन', 'النقل'],
  'Add to message': ['Añadir al mensaje', 'संदेश में जोड़ें', 'إضافة إلى الرسالة'],
  'Email (optional)': [
    'Correo electrónico (opcional)',
    'ईमेल (वैकल्पिक)',
    'البريد الإلكتروني (اختياري)',
  ],
  'Description (optional)': ['Descripción (opcional)', 'विवरण (वैकल्पिक)', 'الوصف (اختياري)'],
  'Image or GIF link': ['Enlace de imagen o GIF', 'चित्र या GIF लिंक', 'رابط صورة أو GIF'],
  'Find a GIF': ['Buscar un GIF', 'GIF खोजें', 'البحث عن GIF'],
  'Back to home': ['Volver al inicio', 'मुख्य पृष्ठ पर वापस', 'العودة للرئيسية'],
  'Please check the following:': [
    'Revise lo siguiente:',
    'कृपया निम्न जाँचें:',
    'يرجى التحقق مما يلي:',
  ],
  'Show password': ['Mostrar contraseña', 'पासवर्ड दिखाएँ', 'إظهار كلمة المرور'],
  'Hide password': ['Ocultar contraseña', 'पासवर्ड छिपाएँ', 'إخفاء كلمة المرور'],
  'Go anywhere': ['Ir a cualquier lugar', 'कहीं भी जाएँ', 'الانتقال لأي مكان'],
  'Find a room or an action': [
    'Buscar una sala o acción',
    'कमरा या क्रिया खोजें',
    'البحث عن غرفة أو إجراء',
  ],
  'Find a room or an action…': [
    'Buscar una sala o acción…',
    'कमरा या क्रिया खोजें…',
    'البحث عن غرفة أو إجراء…',
  ],
  'Search loaded saved messages': [
    'Buscar mensajes guardados cargados',
    'लोड किए गए सहेजे संदेश खोजें',
    'بحث في الرسائل المحفوظة المحملة',
  ],
  'Open in conversation': ['Abrir en conversación', 'बातचीत में खोलें', 'فتح في المحادثة'],
  'Load more saved messages': [
    'Cargar más mensajes guardados',
    'और सहेजे संदेश लोड करें',
    'تحميل المزيد من الرسائل المحفوظة',
  ],
  'Remove saved message': [
    'Quitar mensaje guardado',
    'सहेजा संदेश हटाएँ',
    'إزالة الرسالة المحفوظة',
  ],
  'Take the conversation with you': [
    'Lleva la conversación contigo',
    'बातचीत अपने साथ ले जाएँ',
    'خذ المحادثة معك',
  ],
  'Export format': ['Formato de exportación', 'निर्यात प्रारूप', 'تنسيق التصدير'],
  'Make room for a conversation': [
    'Crea espacio para una conversación',
    'बातचीत के लिए कमरा बनाएँ',
    'إفساح مكان للمحادثة',
  ],
  'Privacy should be understandable': [
    'La privacidad debe ser comprensible',
    'गोपनीयता समझने योग्य होनी चाहिए',
    'يجب أن تكون الخصوصية مفهومة',
  ],
  'Account and room permissions': [
    'Permisos de cuenta y sala',
    'खाते और कमरे की अनुमतियाँ',
    'أذونات الحساب والغرفة',
  ],
  'Private rooms, encrypted in your browser': [
    'Salas privadas cifradas en tu navegador',
    'निजी कमरे आपके ब्राउज़र में एन्क्रिप्ट होते हैं',
    'غرف خاصة مشفرة في متصفحك',
  ],
  'Your browser’s connection matters': [
    'La conexión de tu navegador importa',
    'आपके ब्राउज़र का कनेक्शन महत्वपूर्ण है',
    'اتصال متصفحك مهم',
  ],
  'Protected server-side transport': [
    'Transporte protegido del servidor',
    'सुरक्षित सर्वर परिवहन',
    'نقل محمي من جهة الخادم',
  ],
  'Find the thread': ['Encuentra el hilo', 'संदेश की कड़ी खोजें', 'العثور على سياق الحديث'],
  'Bring someone into the conversation': [
    'Invita a alguien a la conversación',
    'किसी को बातचीत में बुलाएँ',
    'دعوة شخص إلى المحادثة',
  ],
  'No matching room or action. Try “files” or a room name.': [
    'No hay sala ni acción coincidente. Pruebe «files» o el nombre de una sala.',
    'कमरा या क्रिया नहीं मिली। कमरे का नाम खोजें।',
    'لا توجد غرفة أو إجراء مطابق. جرّب اسم غرفة.',
  ],
  'Anyone with this link and a Noise account can join. Share it thoughtfully.': [
    'Cualquier persona con este enlace y una cuenta de Noise puede unirse. Compártelo con cuidado.',
    'इस लिंक और Noise खाते वाला कोई भी जुड़ सकता है। सोचकर साझा करें।',
    'يمكن لأي شخص لديه هذا الرابط وحساب Noise الانضمام. شاركه بعناية.',
  ],
  'Rooms have durable membership. Private rooms need invitation links. Only a message’s author can edit or delete it, and only room members can download attachments.':
    [
      'La pertenencia a las salas se conserva. Las salas privadas requieren invitación. Solo el autor puede editar o borrar su mensaje y solo los miembros pueden descargar adjuntos.',
      'कमरे की सदस्यता बनी रहती है। निजी कमरों में आमंत्रण चाहिए। केवल लेखक अपना संदेश बदल या हटा सकता है और सदस्य संलग्नक डाउनलोड कर सकते हैं।',
      'تستمر عضوية الغرف. تتطلب الغرف الخاصة دعوات. يمكن للكاتب فقط تعديل رسالته أو حذفها، ولأعضاء الغرفة فقط تنزيل المرفقات.',
    ],
  'Public deployments require HTTPS. This local capstone preview uses loopback HTTP on your own machine. Use a deployment you trust with what you share.':
    [
      'Las implementaciones públicas requieren HTTPS. Esta vista local usa HTTP en tu equipo. Comparte solo en una instalación de confianza.',
      'सार्वजनिक सेवाओं के लिए HTTPS आवश्यक है। यह स्थानीय पूर्वावलोकन आपके उपकरण पर HTTP उपयोग करता है। विश्वसनीय सेवा पर ही साझा करें।',
      'تتطلب الخدمات العامة HTTPS. تستخدم هذه المعاينة المحلية HTTP على جهازك. استخدم خدمة تثق بها لما تشاركه.',
    ],
};
for (const [key, values] of Object.entries(primaryTranslations))
  ['es', 'hi', 'ar'].forEach((locale, index) => {
    dictionaries[locale][key] = values[index];
  });
const timingTranslations = {
  'Device report': ['Informe del dispositivo', 'उपकरण की रिपोर्ट', 'تقرير الجهاز'],
  Member: ['Miembro', 'सदस्य', 'عضو'],
  browser_encrypted: [
    'Cifrado en este navegador',
    'इस ब्राउज़र में एन्क्रिप्ट',
    'شُفرت في هذا المتصفح',
  ],
  browser_decrypt: [
    'Descifrado en este navegador',
    'इस ब्राउज़र में डिक्रिप्ट',
    'فُك تشفيرها في هذا المتصفح',
  ],
  api_confirmed: ['Confirmado por la API', 'API द्वारा पुष्टि', 'أكدتها الواجهة'],
  api_request: ['Solicitud a la API', 'API अनुरोध', 'طلب الواجهة'],
};
for (const [key, values] of Object.entries(timingTranslations))
  ['es', 'hi', 'ar'].forEach((locale, index) => {
    dictionaries[locale][key] = values[index];
  });
const workspaceTranslations = {
  'Workspace tools': ['Herramientas', 'कार्यस्थल उपकरण', 'أدوات مساحة العمل'],
  'Room passport & devices': [
    'Pasaporte de sala y dispositivos',
    'कमरे का पासपोर्ट और उपकरण',
    'جواز الغرفة والأجهزة',
  ],
  'Offline vault': ['Bóveda sin conexión', 'ऑफ़लाइन तिजोरी', 'الخزنة دون اتصال'],
  'Encrypted transfers': [
    'Transferencias cifradas',
    'एन्क्रिप्टेड स्थानांतरण',
    'التحويلات المشفرة',
  ],
  'Activity and connection': ['Actividad y conexión', 'गतिविधि और कनेक्शन', 'النشاط والاتصال'],
  'Keep your rooms portable, accessible and in your control.': [
    'Tus salas, portátiles, accesibles y bajo tu control.',
    'आपके कमरे सुलभ और आपके नियंत्रण में।',
    'غرفك محمولة وميسرة وتحت سيطرتك.',
  ],
  'Join a room to use its decisions board.': [
    'Únete a una sala para usar su tablero de decisiones.',
    'निर्णय बोर्ड के लिए कमरे से जुड़ें।',
    'انضم إلى غرفة لاستخدام لوحة قراراتها.',
  ],
  Chats: ['Chats', 'बातचीत', 'المحادثات'],
  Diagnostics: ['Diagnósticos', 'निदान', 'التشخيص'],
  'Command menu': ['Menú de comandos', 'कमांड मेनू', 'قائمة الأوامر'],
  'Find a room': ['Buscar una sala', 'कमरा खोजें', 'البحث عن غرفة'],
  Formatting: ['Formato', 'स्वरूपण', 'التنسيق'],
  'Scan invitation': ['Escanear invitación', 'आमंत्रण स्कैन करें', 'مسح الدعوة'],
  'Share app': ['Compartir aplicación', 'ऐप साझा करें', 'مشاركة التطبيق'],
  'About privacy': ['Sobre la privacidad', 'गोपनीयता के बारे में', 'حول الخصوصية'],
  'Explore Noise': ['Explorar Noise', 'Noise जानें', 'استكشاف Noise'],
  'A hands-on guide': ['Guía práctica', 'व्यावहारिक मार्गदर्शिका', 'دليل عملي'],
  WORKSPACE: ['ESPACIO DE TRABAJO', 'कार्यस्थल', 'مساحة العمل'],
  'YOUR ROOMS': ['TUS SALAS', 'आपके कमरे', 'غرفك'],
  'PROJECT SPACES': ['ESPACIOS DE PROYECTO', 'परियोजना स्थान', 'مساحات المشاريع'],
  'DISCOVER PUBLIC ROOMS': [
    'DESCUBRE SALAS PÚBLICAS',
    'सार्वजनिक कमरे खोजें',
    'اكتشف الغرف العامة',
  ],
  Account: ['Cuenta', 'खाता', 'الحساب'],
  'Vault passphrase': ['Contraseña de la bóveda', 'तिजोरी का पासफ़्रेज़', 'عبارة مرور الخزنة'],
  'Confirm passphrase': ['Confirmar contraseña', 'पासफ़्रेज़ की पुष्टि', 'تأكيد عبارة المرور'],
  'Keep snapshot for': [
    'Conservar copia durante',
    'प्रतिलिपि रखने का समय',
    'الاحتفاظ بالنسخة لمدة',
  ],
  'Lock vault': ['Bloquear bóveda', 'तिजोरी लॉक करें', 'قفل الخزنة'],
  'Prepare offline vault': [
    'Preparar bóveda sin conexión',
    'ऑफ़लाइन तिजोरी तैयार करें',
    'إعداد الخزنة دون اتصال',
  ],
  'Unlock offline vault': ['Desbloquear bóveda', 'ऑफ़लाइन तिजोरी खोलें', 'فتح الخزنة دون اتصال'],
  'Offline draft': ['Borrador sin conexión', 'ऑफ़लाइन ड्राफ़्ट', 'مسودة دون اتصال'],
  Outbox: ['Bandeja de salida', 'आउटबॉक्स', 'صندوق الصادر'],
  'Queue message': ['Poner mensaje en cola', 'संदेश कतार में रखें', 'إضافة الرسالة للطابور'],
  'Refresh snapshot': ['Actualizar copia', 'प्रतिलिपि ताज़ा करें', 'تحديث النسخة'],
  'Saved account': ['Cuenta guardada', 'सहेजा खाता', 'الحساب المحفوظ'],
  'Saved conversation': ['Conversación guardada', 'सहेजी बातचीत', 'المحادثة المحفوظة'],
  'Saved room': ['Sala guardada', 'सहेजा कमरा', 'الغرفة المحفوظة'],
  'Search saved messages': [
    'Buscar mensajes guardados',
    'सहेजे संदेश खोजें',
    'بحث في الرسائل المحفوظة',
  ],
  'Send queued messages': [
    'Enviar mensajes en cola',
    'कतार के संदेश भेजें',
    'إرسال الرسائل المنتظرة',
  ],
  'Remove queued message': [
    'Eliminar mensaje en cola',
    'कतार का संदेश हटाएँ',
    'إزالة الرسالة المنتظرة',
  ],
  'Remove offline vault': [
    'Eliminar bóveda local',
    'ऑफ़लाइन तिजोरी हटाएँ',
    'إزالة الخزنة دون اتصال',
  ],
  'Confirm removal': ['Confirmar eliminación', 'हटाने की पुष्टि', 'تأكيد الإزالة'],
  'Reconnect and sign in': [
    'Reconectar e iniciar sesión',
    'फिर जुड़कर साइन इन करें',
    'أعد الاتصال وسجل الدخول',
  ],
  'Your offline workspace': [
    'Tu espacio sin conexión',
    'आपका ऑफ़लाइन कार्यस्थल',
    'مساحة عملك دون اتصال',
  ],
  'Your conversations, within reach.': [
    'Tus conversaciones, a tu alcance.',
    'आपकी बातचीत आपकी पहुँच में।',
    'محادثاتك في متناولك.',
  ],
  'Snapshot from': ['Copia del', 'प्रतिलिपि का समय', 'نسخة من'],
  'Browser-encrypted room': [
    'Sala cifrada en el navegador',
    'ब्राउज़र में एन्क्रिप्टेड कमरा',
    'غرفة مشفرة في المتصفح',
  ],
  'Server-readable room': [
    'Sala legible por el servidor',
    'सर्वर द्वारा पढ़ने योग्य कमरा',
    'غرفة قابلة لقراءة الخادم',
  ],
  'Message deleted': ['Mensaje eliminado', 'संदेश हटाया गया', 'حُذفت الرسالة'],
  'File requires a connection': [
    'El archivo requiere conexión',
    'फ़ाइल के लिए कनेक्शन चाहिए',
    'يتطلب الملف اتصالاً',
  ],
  'Pause transfer': ['Pausar transferencia', 'स्थानांतरण रोकें', 'إيقاف التحويل مؤقتاً'],
  'Resume transfer': ['Reanudar transferencia', 'स्थानांतरण जारी रखें', 'استئناف التحويل'],
  'Cancel transfer': ['Cancelar transferencia', 'स्थानांतरण रद्द करें', 'إلغاء التحويل'],
  'Upload progress': ['Progreso de carga', 'अपलोड प्रगति', 'تقدم الرفع'],
  day: ['día', 'दिन', 'يوم'],
  days: ['días', 'दिन', 'أيام'],
  messages: ['mensajes', 'संदेश', 'رسائل'],
  'Choose what stays on this device, and for how long.': [
    'Elige qué queda en este dispositivo y por cuánto tiempo.',
    'इस उपकरण पर क्या और कितने समय तक रखना है, चुनें।',
    'اختر ما يبقى على هذا الجهاز ومدة بقائه.',
  ],
  'A password-protected snapshot on this trusted device. Files remain online. No background delivery is promised.':
    [
      'Una copia protegida por contraseña en este dispositivo de confianza. Los archivos siguen en línea. No se promete envío en segundo plano.',
      'इस विश्वसनीय उपकरण पर पासवर्ड से सुरक्षित प्रतिलिपि। फ़ाइलें ऑनलाइन रहती हैं। पृष्ठभूमि में संदेश भेजने की गारंटी नहीं है।',
      'نسخة محمية بكلمة مرور على هذا الجهاز الموثوق. تبقى الملفات عبر الإنترنت. لا يُضمن التسليم في الخلفية.',
    ],
  'This is a local copy, not live membership or history.': [
    'Esta es una copia local, sin membresía ni historial en vivo.',
    'यह स्थानीय प्रतिलिपि है, सदस्यता या इतिहास का ताज़ा दृश्य नहीं।',
    'هذه نسخة محلية وليست عضوية أو سجلاً حياً.',
  ],
  'Save up to 10 rooms · latest 100 messages each': [
    'Guardar hasta 10 salas · los últimos 100 mensajes de cada una',
    'अधिकतम 10 कमरे · हर कमरे के नवीनतम 100 संदेश',
    'حفظ حتى 10 غرف · آخر 100 رسالة لكل غرفة',
  ],
  'This is a trusted device. I understand that offline copies remain until expiry or removal, even if room access changes.':
    [
      'Este dispositivo es de confianza. Entiendo que las copias permanecen hasta que caduquen o se borren, aunque cambie el acceso a la sala.',
      'यह विश्वसनीय उपकरण है। मैं समझता हूँ कि कमरे की पहुँच बदलने पर भी प्रतिलिपि समाप्ति या हटाने तक रहती है।',
      'هذا جهاز موثوق. أفهم أن النسخ تبقى حتى انتهاء صلاحيتها أو حذفها حتى لو تغير الوصول للغرفة.',
    ],
  'Offline access does not sign you in. The passphrase unlocks only this local snapshot.': [
    'El acceso sin conexión no inicia sesión. La contraseña solo desbloquea esta copia local.',
    'ऑफ़लाइन पहुँच से साइन इन नहीं होता। पासफ़्रेज़ केवल यह स्थानीय प्रतिलिपि खोलता है।',
    'الوصول دون اتصال لا يسجل دخولك. تفتح عبارة المرور هذه النسخة المحلية فقط.',
  ],
  'No saved vault is available. Connect and sign in to prepare one.': [
    'No hay bóveda guardada. Conéctate e inicia sesión para prepararla.',
    'सहेजी तिजोरी उपलब्ध नहीं है। बनाने के लिए जुड़ें और साइन इन करें।',
    'لا توجد خزنة محفوظة. اتصل وسجل الدخول لإعداد واحدة.',
  ],
  'Remove this local snapshot and all its queued messages? Your server history stays available.': [
    '¿Eliminar esta copia y sus mensajes en cola? El historial del servidor sigue disponible.',
    'यह स्थानीय प्रतिलिपि और कतार के सभी संदेश हटाएँ? सर्वर का इतिहास उपलब्ध रहेगा।',
    'حذف هذه النسخة المحلية وكل رسائلها المنتظرة؟ يبقى سجل الخادم متاحاً.',
  ],
  'No saved transfers. Encrypted file uploads appear here until confirmed.': [
    'No hay transferencias guardadas. Las cargas cifradas aparecen aquí hasta confirmarse.',
    'कोई सहेजा स्थानांतरण नहीं। एन्क्रिप्टेड अपलोड पुष्टि तक यहाँ दिखेंगे।',
    'لا توجد تحويلات محفوظة. تظهر الملفات المشفرة هنا حتى تأكيدها.',
  ],
  'Ciphertext stored on this browser until completion or cancellation. Staging expires after 24 hours.':
    [
      'Los datos cifrados se guardan en este navegador hasta finalizar o cancelar. La preparación caduca en 24 horas.',
      'एन्क्रिप्टेड डेटा पूरा या रद्द होने तक इस ब्राउज़र में रहता है। तैयारी 24 घंटे बाद समाप्त होती है।',
      'تُخزن البيانات المشفرة في هذا المتصفح حتى الاكتمال أو الإلغاء. تنتهي مهلة التجهيز بعد 24 ساعة.',
    ],
  'Pause, resume or remove an interrupted file without selecting it again.': [
    'Pausa, reanuda o elimina un archivo interrumpido sin volver a seleccionarlo.',
    'बिना फ़ाइल दोबारा चुने रुका स्थानांतरण रोकें, जारी करें या हटाएँ।',
    'أوقف الملف المتقطع أو استأنفه أو احذفه دون اختياره مجدداً.',
  ],
};
for (const [key, values] of Object.entries(workspaceTranslations))
  ['es', 'hi', 'ar'].forEach((locale, index) => {
    dictionaries[locale][key] = values[index];
  });
const settingsTranslations = {
  'Profile & settings': ['Perfil y ajustes', 'प्रोफ़ाइल और सेटिंग्स', 'الملف الشخصي والإعدادات'],
  'Your identity, account, and preferences in one place.': [
    'Tu identidad, cuenta y preferencias en un lugar.',
    'पहचान, खाता और पसंद एक जगह।',
    'هويتك وحسابك وتفضيلاتك في مكان واحد.',
  ],
  'Settings sections': ['Secciones de ajustes', 'सेटिंग्स के भाग', 'أقسام الإعدادات'],
  'How you appear': ['Cómo te ven', 'आप कैसे दिखते हैं', 'كيف تظهر'],
  'Use a name your collaborators will recognize.': [
    'Usa un nombre que tus colaboradores reconozcan.',
    'ऐसा नाम रखें जिसे सहयोगी पहचानें।',
    'استخدم اسماً يعرفه زملاؤك.',
  ],
  'Avatar color': ['Color del avatar', 'अवतार का रंग', 'لون الصورة الرمزية'],
  'Save profile': ['Guardar perfil', 'प्रोफ़ाइल सहेजें', 'حفظ الملف الشخصي'],
  'Make it comfortable': ['Ponte cómodo', 'अपने अनुसार बनाएँ', 'اجعلها مريحة'],
  'These preferences apply immediately on this device.': [
    'Estas preferencias se aplican de inmediato en este dispositivo.',
    'ये पसंद इस उपकरण पर तुरंत लागू होती हैं।',
    'تُطبق هذه التفضيلات فوراً على هذا الجهاز.',
  ],
  'Choose the surface that works for you.': [
    'Elige el aspecto que prefieras.',
    'अपने लिए उपयुक्त रूप चुनें।',
    'اختر المظهر الذي يناسبك.',
  ],
  'Appearance theme': ['Tema de apariencia', 'दृश्य थीम', 'سمة المظهر'],
  'Reading size': ['Tamaño de lectura', 'पढ़ने का आकार', 'حجم القراءة'],
  'Enlarge conversation text, filenames, and the composer.': [
    'Amplía texto, nombres de archivo y editor.',
    'बातचीत, फ़ाइल नाम और लेखन का आकार बढ़ाएँ।',
    'كبّر نص المحادثة وأسماء الملفات ومحرر الرسائل.',
  ],
  'Standard · 100%': ['Estándar · 100%', 'सामान्य · 100%', 'عادي · 100%'],
  'Large · 115%': ['Grande · 115%', 'बड़ा · 115%', 'كبير · 115%'],
  'Larger · 130%': ['Más grande · 130%', 'और बड़ा · 130%', 'أكبر · 130%'],
  'High contrast': ['Alto contraste', 'उच्च कंट्रास्ट', 'تباين عالٍ'],
  'Opaque surfaces and stronger borders for easier reading.': [
    'Superficies opacas y bordes marcados para leer mejor.',
    'आसान पढ़ने के लिए ठोस सतह और स्पष्ट किनारे।',
    'أسطح معتمة وحدود أوضح لتسهيل القراءة.',
  ],
  'Reduce motion': ['Reducir movimiento', 'गति कम करें', 'تقليل الحركة'],
  'Reduce visual effects': [
    'Reducir efectos visuales',
    'दृश्य प्रभाव कम करें',
    'تقليل المؤثرات المرئية',
  ],
  'Use opaque surfaces and disable pointer depth. Useful on less powerful devices.': [
    'Usa superficies opacas y desactiva la profundidad del puntero. Útil en dispositivos menos potentes.',
    'ठोस सतह रखें और पॉइंटर की गहराई बंद करें। कम शक्ति वाले उपकरणों के लिए उपयोगी।',
    'استخدم أسطحاً معتمة وعطل عمق المؤشر. مفيد للأجهزة الأقل قوة.',
  ],
  'Change your password': ['Cambia tu contraseña', 'अपना पासवर्ड बदलें', 'تغيير كلمة مرورك'],
  'Current password': ['Contraseña actual', 'वर्तमान पासवर्ड', 'كلمة المرور الحالية'],
  'New password': ['Nueva contraseña', 'नया पासवर्ड', 'كلمة المرور الجديدة'],
  'Confirm new password': [
    'Confirmar nueva contraseña',
    'नए पासवर्ड की पुष्टि',
    'تأكيد كلمة المرور الجديدة',
  ],
  'Change password': ['Cambiar contraseña', 'पासवर्ड बदलें', 'تغيير كلمة المرور'],
  'Your session': ['Tu sesión', 'आपका सत्र', 'جلستك'],
  'Signed in as': ['Sesión iniciada como', 'साइन इन उपयोगकर्ता', 'تم تسجيل الدخول باسم'],
  'on this device.': ['en este dispositivo.', 'इस उपकरण पर।', 'على هذا الجهاز.'],
  'Choose a unique passphrase with at least 12 characters. Changing it signs out your other sessions.':
    [
      'Elige una contraseña única de al menos 12 caracteres. Al cambiarla se cierran las otras sesiones.',
      'कम से कम 12 अक्षरों का अनूठा पासफ़्रेज़ चुनें। बदलने पर अन्य सत्र साइन आउट होंगे।',
      'اختر عبارة مرور فريدة من 12 حرفاً على الأقل. يؤدي تغييرها إلى إنهاء جلساتك الأخرى.',
    ],
  '1–40 characters. Your username stays the same.': [
    'Entre 1 y 40 caracteres. Tu usuario no cambia.',
    '1–40 अक्षर। उपयोगकर्ता नाम वही रहेगा।',
    'من 1 إلى 40 حرفاً. يبقى اسم المستخدم كما هو.',
  ],
  'At least 12 characters; up to 256 characters.': [
    'De 12 a 256 caracteres.',
    'कम से कम 12, अधिकतम 256 अक्षर।',
    'من 12 إلى 256 حرفاً.',
  ],
  'Enter the same new password again.': [
    'Repite la nueva contraseña.',
    'वही नया पासवर्ड फिर लिखें।',
    'أدخل كلمة المرور الجديدة نفسها مجدداً.',
  ],
  'Enter the password you currently use, even if it is shorter than 12 characters.': [
    'Introduce tu contraseña actual aunque tenga menos de 12 caracteres.',
    'अपना वर्तमान पासवर्ड लिखें, भले ही 12 अक्षरों से छोटा हो।',
    'أدخل كلمة مرورك الحالية حتى لو كانت أقصر من 12 حرفاً.',
  ],
  'Private activity notifications': [
    'Notificaciones privadas de actividad',
    'निजी गतिविधि सूचनाएँ',
    'إشعارات نشاط خاصة',
  ],
  'Browser permission': ['Permiso del navegador', 'ब्राउज़र अनुमति', 'إذن المتصفح'],
  'Enable private notifications': [
    'Activar notificaciones privadas',
    'निजी सूचनाएँ चालू करें',
    'تفعيل الإشعارات الخاصة',
  ],
  'Turn off notifications': ['Desactivar notificaciones', 'सूचनाएँ बंद करें', 'إيقاف الإشعارات'],
  'Send a test notification': [
    'Enviar notificación de prueba',
    'परीक्षण सूचना भेजें',
    'إرسال إشعار تجريبي',
  ],
  'Connection preference': ['Preferencia de conexión', 'कनेक्शन की पसंद', 'تفضيل الاتصال'],
  'Update frequency': ['Frecuencia de actualización', 'अपडेट की आवृत्ति', 'تكرار التحديث'],
  'Responsive · every 2 seconds while active': [
    'Ágil · cada 2 segundos cuando está activo',
    'तेज़ · सक्रिय होने पर हर 2 सेकंड',
    'سريع · كل ثانيتين أثناء النشاط',
  ],
  'Low data · every 10 seconds while active': [
    'Pocos datos · cada 10 segundos cuando está activo',
    'कम डेटा · सक्रिय होने पर हर 10 सेकंड',
    'بيانات أقل · كل 10 ثوانٍ أثناء النشاط',
  ],
  'Useful alerts, without putting conversations on your lock screen.': [
    'Alertas útiles sin mostrar conversaciones en la pantalla de bloqueo.',
    'लॉक स्क्रीन पर बातचीत दिखाए बिना उपयोगी सूचनाएँ।',
    'تنبيهات مفيدة دون عرض المحادثات على شاشة القفل.',
  ],
  ciphertext_reused: [
    'Paquete cifrado reutilizado para reintentar',
    'दोबारा भेजने के लिए एन्क्रिप्टेड पैकेट उपयोग हुआ',
    'أُعيد استخدام الحزمة المشفرة للمحاولة',
  ],
  'Make a private room': ['Crea una sala privada', 'निजी कमरा बनाएँ', 'إنشاء غرفة خاصة'],
  'Bring a second browser': [
    'Usa un segundo navegador',
    'दूसरा ब्राउज़र लाएँ',
    'استخدام متصفح ثانٍ',
  ],
  'Give a thought some context': [
    'Da contexto a una idea',
    'विचार को संदर्भ दें',
    'إعطاء الفكرة سياقاً',
  ],
  'Find it again': ['Encuéntralo de nuevo', 'फिर से खोजें', 'العثور عليها مجدداً'],
  'Keep the useful parts': ['Guarda lo útil', 'उपयोगी बातें रखें', 'الاحتفاظ بالمفيد'],
  'Visit your collection': ['Visita tu colección', 'अपना संग्रह देखें', 'زيارة مجموعتك'],
  'Understand your room key': [
    'Comprende la clave de sala',
    'कमरे की कुंजी समझें',
    'فهم مفتاح غرفتك',
  ],
  'Inspect the transport': ['Inspecciona el transporte', 'परिवहन जाँचें', 'فحص النقل'],
  'Open room invitation': ['Abrir invitación de sala', 'कमरे का आमंत्रण खोलें', 'فتح دعوة الغرفة'],
  'Go to the conversation': ['Ir a la conversación', 'बातचीत में जाएँ', 'الانتقال للمحادثة'],
  'Open shared files': ['Abrir archivos compartidos', 'साझा फ़ाइलें खोलें', 'فتح الملفات المشتركة'],
  'Open Saved': ['Abrir guardados', 'सहेजे गए खोलें', 'فتح المحفوظات'],
  'Export current room': [
    'Exportar sala actual',
    'वर्तमान कमरा निर्यात करें',
    'تصدير الغرفة الحالية',
  ],
  'Open settings': ['Abrir ajustes', 'सेटिंग्स खोलें', 'فتح الإعدادات'],
  'Open key and recovery': [
    'Abrir clave y recuperación',
    'कुंजी और रिकवरी खोलें',
    'فتح المفتاح والاسترداد',
  ],
  'Open transport lab': [
    'Abrir laboratorio de transporte',
    'परिवहन प्रयोगशाला खोलें',
    'فتح مختبر النقل',
  ],
  Reset: ['Reiniciar', 'रीसेट करें', 'إعادة الضبط'],
  'Exploration steps': ['Pasos de exploración', 'जानने के चरण', 'خطوات الاستكشاف'],
  'You mark a step complete after trying it.': [
    'Marca un paso cuando lo hayas probado.',
    'आज़माने के बाद चरण को पूरा चिह्नित करें।',
    'حدد الخطوة مكتملة بعد تجربتها.',
  ],
  'Already have an account?': ['¿Ya tienes cuenta?', 'पहले से खाता है?', 'لديك حساب بالفعل؟'],
  'New to Noise?': ['¿Nuevo en Noise?', 'Noise पर नए हैं?', 'جديد على Noise؟'],
  'Create an account': ['Crear una cuenta', 'खाता बनाएँ', 'إنشاء حساب'],
  'Make yourself at home': ['Siéntete como en casa', 'अपना स्थान बनाएँ', 'اشعر كأنك في بيتك'],
  'Your workspace is waiting': [
    'Tu espacio te espera',
    'आपका कार्यस्थल तैयार है',
    'مساحة عملك تنتظرك',
  ],
  'Start a good conversation.': [
    'Empieza una buena conversación.',
    'अच्छी बातचीत शुरू करें।',
    'ابدأ محادثة جيدة.',
  ],
  'Good to see you again.': [
    'Qué bueno verte de nuevo.',
    'फिर मिलकर अच्छा लगा।',
    'سعدنا برؤيتك مجدداً.',
  ],
  'Create an account, find your room, and get the work moving.': [
    'Crea una cuenta, encuentra tu sala y empieza a trabajar.',
    'खाता बनाएँ, कमरा खोजें और काम आगे बढ़ाएँ।',
    'أنشئ حساباً واعثر على غرفتك وابدأ العمل.',
  ],
  'Sign in to pick up where you left off.': [
    'Inicia sesión para continuar donde lo dejaste.',
    'जहाँ छोड़ा था वहीं से जारी रखने के लिए साइन इन करें।',
    'سجل الدخول للمتابعة من حيث توقفت.',
  ],
};
for (const [key, values] of Object.entries(settingsTranslations))
  ['es', 'hi', 'ar'].forEach((locale, index) => {
    dictionaries[locale][key] = values[index];
  });
const guideTranslations = {
  'Choose Create a room, enter a name, keep By invitation selected, and create it. The room strip should say End-to-end encrypted. Main Room and older rooms remain server-readable.':
    [
      'Crea una sala, ponle nombre y conserva «Por invitación». Verifica que diga cifrado de extremo a extremo. La sala principal y las antiguas siguen legibles por el servidor.',
      'कमरा बनाएँ, नाम दें और आमंत्रण विकल्प रखें। एंड-टू-एंड एन्क्रिप्शन का संकेत जाँचें। मुख्य और पुराने कमरे सर्वर द्वारा पढ़े जा सकते हैं।',
      'أنشئ غرفة وسمّها واترك خيار الدعوة. تحقق من ظهور التشفير من طرف لطرف. تبقى الغرفة الرئيسية والقديمة قابلة لقراءة الخادم.',
    ],
  'Open Invite to room. Copy the full invitation into a second browser profile or scan its QR. Create another account, join, and exchange a message in each direction. A phone needs a reachable HTTPS server, not this computer’s localhost.':
    [
      'Abre la invitación. Cópiala completa en otro navegador o escanea su QR. Crea otra cuenta, únete y prueba mensajes en ambas direcciones. El móvil necesita un servidor HTTPS accesible.',
      'आमंत्रण खोलें। पूरा लिंक दूसरे ब्राउज़र में खोलें या QR स्कैन करें। दूसरा खाता बनाकर जुड़ें और दोनों ओर संदेश भेजें। फ़ोन को पहुँच योग्य HTTPS सर्वर चाहिए।',
      'افتح الدعوة وانسخها كاملة إلى متصفح آخر أو امسح رمزها. أنشئ حساباً آخر وانضم وتبادل الرسائل. يحتاج الهاتف إلى خادم HTTPS يمكن الوصول إليه.',
    ],
  'Send a message. Open its three-dot menu to reply, react, copy text, save it, edit it, or inspect its history. Edit and delete are available only for your own messages.':
    [
      'Envía un mensaje. Su menú permite responder, reaccionar, copiar, guardar, editar y ver el historial. Solo puedes editar y borrar tus propios mensajes.',
      'संदेश भेजें। उसके मेनू से जवाब, प्रतिक्रिया, कॉपी, सहेजना, संपादन और इतिहास देखें। केवल अपने संदेश बदल या हटा सकते हैं।',
      'أرسل رسالة. تتيح قائمتها الرد والتفاعل والنسخ والحفظ والتعديل وعرض السجل. يمكنك تعديل رسائلك وحذفها فقط.',
    ],
  'Search a distinctive word. Search runs on this device and opens the message in context. The search panel explains its history limit; locked rooms need their original invitation key.':
    [
      'Busca una palabra distintiva. La búsqueda se hace en este dispositivo y abre el contexto. El panel explica los límites; las salas bloqueadas necesitan su clave original.',
      'विशिष्ट शब्द खोजें। खोज इस उपकरण पर होती है और संदेश संदर्भ में खुलता है। पैनल इतिहास सीमा बताता है; लॉक कमरों को मूल कुंजी चाहिए।',
      'ابحث عن كلمة مميزة. يجري البحث على هذا الجهاز ويفتح سياق الرسالة. توضح اللوحة حدود السجل؛ تحتاج الغرف المقفلة إلى مفتاحها الأصلي.',
    ],
  'Use the paperclip to upload a text file. In an encrypted room its filename and contents are encrypted before upload. Open Files to download it, and Saved to revisit a message you saved.':
    [
      'Adjunta un archivo de texto. En salas cifradas, el nombre y los datos se cifran antes de subir. Abre Archivos para descargar y Guardados para volver a los mensajes.',
      'क्लिप से टेक्स्ट फ़ाइल भेजें। एन्क्रिप्टेड कमरे में नाम और डेटा अपलोड से पहले एन्क्रिप्ट होते हैं। डाउनलोड के लिए फ़ाइलें और संदेशों के लिए सहेजे गए खोलें।',
      'أرفق ملفاً نصياً. في الغرف المشفرة يُشفر الاسم والمحتوى قبل الرفع. افتح الملفات للتنزيل والمحفوظات للعودة للرسائل.',
    ],
  'Saved messages stay linked to their originals. Save one from the message menu, open it here, and return to its place in the conversation.':
    [
      'Los mensajes guardados mantienen el vínculo al original. Guarda uno desde su menú, ábrelo aquí y vuelve a su lugar en la conversación.',
      'सहेजे संदेश मूल संदेश से जुड़े रहते हैं। मेनू से सहेजें, यहाँ खोलें और बातचीत में उसके स्थान पर लौटें।',
      'تبقى الرسائل المحفوظة مرتبطة بأصولها. احفظ رسالة من قائمتها وافتحها هنا ثم عد إلى مكانها في المحادثة.',
    ],
  'Export this room as Markdown or JSON. Encrypted rooms decrypt the transcript locally. Downloaded transcripts are readable local copies; room and file keys are excluded.':
    [
      'Exporta la sala como Markdown o JSON. Las salas cifradas se descifran localmente. La descarga es una copia legible; no incluye claves de sala ni de archivos.',
      'कमरा Markdown या JSON में निर्यात करें। एन्क्रिप्टेड इतिहास स्थानीय रूप से खुलता है। डाउनलोड पढ़ने योग्य प्रति है; कमरे और फ़ाइल की कुंजियाँ शामिल नहीं होतीं।',
      'صدّر الغرفة بصيغة Markdown أو JSON. تُفك الغرف المشفرة محلياً. التنزيل نسخة مقروءة ولا يشمل مفاتيح الغرفة والملفات.',
    ],
  'In Settings → Appearance, try light/dark, 130% reading text, high contrast, reduced motion and reduced effects. These are device preferences, so you can tailor your own workspace.':
    [
      'En Ajustes → Apariencia prueba el tema, texto al 130%, alto contraste y menos movimiento y efectos. Son preferencias de este dispositivo.',
      'सेटिंग्स → रूप में थीम, 130% पाठ, उच्च कंट्रास्ट, कम गति और प्रभाव आज़माएँ। ये इस उपकरण की पसंद हैं।',
      'في الإعدادات ← المظهر جرّب السمة والنص 130% والتباين العالي وتقليل الحركة والمؤثرات. هذه تفضيلات خاصة بهذا الجهاز.',
    ],
  'Keep the full original invitation securely. On a fresh browser, sign in and use Room key and recovery to import it. A fingerprint identifies the shared key, not a verified person. Keys stay on this device after sign-out.':
    [
      'Guarda la invitación original completa de forma segura. En un navegador nuevo importa la clave desde recuperación. La huella identifica una clave compartida, no una persona verificada. Las claves quedan tras cerrar sesión.',
      'पूरा मूल आमंत्रण सुरक्षित रखें। नए ब्राउज़र में रिकवरी से कुंजी आयात करें। फ़िंगरप्रिंट साझा कुंजी की पहचान है, व्यक्ति की पुष्टि नहीं। साइन आउट के बाद कुंजियाँ उपकरण पर रहती हैं।',
      'احفظ الدعوة الأصلية الكاملة بأمان. استورد المفتاح من الاسترداد في متصفح جديد. تحدد البصمة المفتاح المشترك لا هوية شخص موثقة. تبقى المفاتيح بعد تسجيل الخروج.',
    ],
  'Open Diagnostics, run Security checks, then Performance. Export measured benchmark results. This is the server-side Noise transport; the landing’s local encryption experiment is a separate browser demo.':
    [
      'Abre Diagnósticos, ejecuta Seguridad y Rendimiento. Exporta las mediciones. Este es el transporte Noise del servidor; la demostración de la portada es un experimento local independiente.',
      'निदान खोलें, सुरक्षा और प्रदर्शन जाँचें। माप निर्यात करें। यह सर्वर का Noise परिवहन है; मुख्य पृष्ठ का प्रयोग अलग स्थानीय ब्राउज़र उदाहरण है।',
      'افتح التشخيص وشغّل الأمان والأداء ثم صدّر القياسات. هذا نقل Noise للخادم؛ تجربة الصفحة الرئيسية مثال محلي منفصل.',
    ],
};
for (const [key, values] of Object.entries(guideTranslations))
  ['es', 'hi', 'ar'].forEach((locale, index) => {
    dictionaries[locale][key] = values[index];
  });
const Context = createContext({ locale: 'en', dir: 'ltr', t: (s) => s, setLocale: () => {} });
export function I18nProvider({ children }) {
  const [locale, setLocale] = useState(() => {
    try {
      return ['en', 'es', 'hi', 'ar'].includes(localStorage.getItem('noise-locale'))
        ? localStorage.getItem('noise-locale')
        : 'en';
    } catch {
      return 'en';
    }
  });
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    try {
      localStorage.setItem('noise-locale', locale);
    } catch {}
  }, [locale, dir]);
  return (
    <Context.Provider value={{ locale, dir, setLocale, t: (s) => dictionaries[locale]?.[s] || s }}>
      {children}
    </Context.Provider>
  );
}
export const useI18n = () => useContext(Context);
export function LanguageSelect() {
  const { locale, setLocale, t } = useI18n();
  return (
    <label className="field">
      {t('Language')}
      <select aria-label={t('Language')} value={locale} onChange={(e) => setLocale(e.target.value)}>
        <option value="en">English</option>
        <option value="es">Español</option>
        <option value="hi">हिन्दी</option>
        <option value="ar">العربية</option>
      </select>
    </label>
  );
}
