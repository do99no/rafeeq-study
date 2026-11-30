/**
 * علامة رفيق: كتاب مفتوح تعلوه نجمة ذهبية صغيرة، أي «رفيق يهديك في كتابك».
 * أصلية، بخطوط بسيطة تبقى واضحة من 20 إلى 96 بكسل، بلونين من الهوية (بنفسجي ملكي وذهبي)، وتعمل على الخلفيات الفاتحة والداكنة.
 */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 48 48" role="img" aria-hidden="true" focusable="false">
      <rect width="48" height="48" rx="14" fill="var(--logo-bg, #5b3fa6)" />
      {/* صفحتا الكتاب: انحناءة لطيفة تلتقي عند الكعب */}
      <path d="M24 17.5c-3.6-2.6-8-3.6-13-3.4v19.4c5-.2 9.4.8 13 3.4 3.6-2.6 8-3.6 13-3.4V14.1c-5-.2-9.4.8-13 3.4Z" fill="#fffdf9" />
      <path d="M24 17.5v19.4" stroke="var(--logo-bg, #5b3fa6)" strokeWidth="1.6" strokeLinecap="round" />
      {/* سطور خفيفة على الصفحتين */}
      <path d="M14.5 20.2c2.6 0 4.8.5 6.7 1.5M14.5 24.4c2.6 0 4.8.5 6.7 1.5M33.5 20.2c-2.6 0-4.8.5-6.7 1.5M33.5 24.4c-2.6 0-4.8.5-6.7 1.5" stroke="#cbbdf0" strokeWidth="1.3" strokeLinecap="round" fill="none" />
      {/* النجمة الهادية */}
      <path d="M36 4.8l1.25 3.05 3.05 1.25-3.05 1.25L36 13.4l-1.25-3.05L31.7 9.1l3.05-1.25L36 4.8Z" fill="#e2b85a" />
    </svg>
  )
}
