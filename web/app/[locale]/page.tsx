import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BrandMark, GracefulMindsLogo } from '@/components/BrandMark'
import { LanguageLinks, LanguageMenu } from '@/components/LanguageMenu'
import { LANDING } from '@/lib/landingLocales'
import { PRO_PRICE_GBP, PRO_PRICE_TEXT } from '@/lib/pricing'
import { LANGUAGE_ALTERNATES, LOCALES } from '@/lib/siteLanguage'
import { extrasFor } from '@/lib/landingLocaleExtras'
import { BrowserInstead, HeroButtons, LandingProvider, MainButton, SampleButton, SignInLink, StartNote } from '@/components/landing/DeviceStart'
import { Testimonials } from '@/components/landing/Testimonials'
import { getTestimonials } from '@/lib/testimonials'
import { Pricing } from '@/components/landing/Pricing'
import { PageLanguage } from './locale-client'

// The home page in other languages (copy in lib/landingLocales.ts). Anything
// that is not one of those languages is still a 404.
export const dynamicParams = false
export const generateStaticParams = () => LOCALES.map(locale => ({ locale }))

type Props = { params: Promise<{ locale: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params
  const t = LANDING[locale]
  if (!t) return {}
  const url = `https://www.demist.app/${locale}`
  return {
    title: { absolute: t.title },
    description: t.description,
    alternates: { canonical: url, languages: LANGUAGE_ALTERNATES },
    openGraph: {
      title: t.title, description: t.description, url, type: 'website', locale: t.og,
      images: [{ url: 'https://www.demist.app/og', width: 1200, height: 630, alt: 'Demist' }],
    },
    twitter: { card: 'summary_large_image', title: t.title, description: t.description, images: ['https://www.demist.app/og'] },
  }
}

export default async function LocalLanding({ params }: Props) {
  const { locale } = await params
  const t = LANDING[locale]
  const more = extrasFor(locale)
  if (!t || !more) notFound()
  const faq = t.faq.map(([q, a]) => [q, a.replace('{m}', PRO_PRICE_TEXT.monthly).replace('{y}', PRO_PRICE_TEXT.yearly)])
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: 'Demist',
        url: `https://www.demist.app/${locale}`,
        inLanguage: locale,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Web, Windows',
        description: t.description,
        offers: [
          { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
          { '@type': 'Offer', name: 'Demist Pro', price: PRO_PRICE_GBP.monthly.toFixed(2), priceCurrency: 'GBP' },
        ],
      },
      {
        '@type': 'FAQPage',
        inLanguage: locale,
        mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      },
    ],
  }

  return (
    <LandingProvider locale={locale} labels={{ ...more.device, browser: t.cta, note: t.ctaNote }} sample={more.sample}>
    <main lang={locale} className="relative overflow-x-hidden" style={{ background: 'var(--bg)', color: 'var(--fg)' }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <PageLanguage locale={locale} />

      <header className="flex items-center justify-between gap-3 px-5 sm:px-12 h-16">
        <BrandMark />
        <div className="flex items-center gap-3 sm:gap-4">
          <LanguageMenu current={locale} label={t.languageLabel} />
          <SignInLink className="text-[13px] font-medium whitespace-nowrap hover:opacity-70 transition-opacity">{t.signIn}</SignInLink>
        </div>
      </header>

      <section className="flex flex-col items-center text-center px-6 pt-16 sm:pt-24 pb-20">
        <h1 className="text-[38px] sm:text-[58px] lg:text-[66px] font-bold tracking-tight leading-[1.08] mb-6 max-w-4xl text-balance">
          <span style={{ color: 'var(--accent)' }}>{t.h1[0]}</span> {t.h1[1]}
        </h1>
        <p className="text-[16px] sm:text-[18px] leading-relaxed mb-9 max-w-[560px]" style={{ color: 'var(--fg-muted)' }}>{t.sub}</p>
        <HeroButtons className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 mb-3 w-full sm:w-auto">
          <MainButton placement="hero_main" />
          <SampleButton from="hero">{more.sampleButton}</SampleButton>
        </HeroButtons>
        <StartNote className="mb-1" />
        <div className="max-w-[420px] mb-12"><BrowserInstead placement="hero" /></div>

        <div className="w-full max-w-[380px] rounded-3xl p-5 text-left" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-md)' }}>
          <div className="flex items-center justify-between mb-4 text-[12px]" style={{ color: 'var(--fg-faint)' }}>
            <span className="flex items-center gap-2"><span aria-hidden className="w-1.5 h-1.5 rounded-full bg-red-500" /><span className="font-mono">12:34</span></span>
            <span>{t.demo.subject}</span>
          </div>
          <p className="text-[13px] mb-4 leading-relaxed" style={{ color: 'var(--fg-muted)' }}>
            {t.demo.before}<span className="font-medium" style={{ color: 'var(--accent)' }}>{t.demo.term}</span>{t.demo.after}
          </p>
          <div className="rounded-2xl p-4 flex items-stretch gap-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
            <div className="w-[3px] rounded-full shrink-0" style={{ background: 'var(--accent-solid)' }} />
            <div>
              <p className="text-[11px] font-semibold mb-1" style={{ color: 'var(--accent)' }}>{t.demo.label}</p>
              <p className="text-[14px] font-semibold mb-1 first-letter:uppercase">{t.demo.term}</p>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{t.demo.definition}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="px-6 sm:px-12 py-16 max-w-2xl mx-auto">
        <h2 className="text-[28px] sm:text-[36px] font-bold tracking-tight text-center mb-8">{t.stepsTitle}</h2>
        <ol>
          {t.steps.map(([title, body], i) => (
            <li key={title} className="flex gap-5 py-6" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
              <span aria-hidden className="text-[17px] font-bold tabular-nums w-5 shrink-0" style={{ color: 'var(--accent)' }}>{i + 1}</span>
              <div>
                <h3 className="text-[17px] font-semibold mb-1.5">{title}</h3>
                <p className="text-[15px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="px-6 sm:px-12 py-16 max-w-5xl mx-auto">
        <h2 className="text-[28px] sm:text-[36px] font-bold tracking-tight text-center mb-10 text-balance">{t.featuresTitle}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {t.features.map(([title, body]) => (
            <div key={title} className="rounded-2xl p-6" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <h3 className="text-[16px] font-semibold mb-2">{title}</h3>
              <p className="text-[14px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{body}</p>
            </div>
          ))}
        </div>
      </section>

      <Testimonials reviews={await getTestimonials()} title={more.students} />

      <Pricing copy={more.pricing} />

      <section id="faq" className="px-6 sm:px-12 py-16 max-w-3xl mx-auto">
        <h2 className="text-[28px] sm:text-[36px] font-bold tracking-tight text-center mb-8">{t.faqTitle}</h2>
        {faq.map(([q, a]) => (
          <details key={q} className="py-5" style={{ borderBottom: '1px solid var(--border)' }}>
            <summary className="text-[16px] font-semibold cursor-pointer">{q}</summary>
            <p className="mt-3 text-[15px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{a}</p>
          </details>
        ))}
      </section>

      <section className="px-6 py-24 text-center">
        <h2 className="text-[30px] sm:text-[44px] font-bold tracking-tight mb-8 leading-[1.12] max-w-xl mx-auto text-balance">{t.finalTitle}</h2>
        <MainButton placement="final_main" />
        <div className="mt-3 max-w-[420px] mx-auto"><BrowserInstead placement="final" /></div>
        <div className="flex justify-center mt-20"><GracefulMindsLogo width={260} /></div>
      </section>

      {/* Bottom padding on phones clears the fixed button. */}
      <footer className="px-6 sm:px-12 pt-8 pb-28 sm:pb-8 flex flex-col gap-4 text-[12px]" style={{ borderTop: '1px solid var(--border)', color: 'var(--fg-faint)' }}>
        <LanguageLinks current={locale} />
        <div className="flex flex-wrap items-center gap-5">
          <a href="/about" hrefLang="en">{t.footer.about}</a>
          <a href="/support" hrefLang="en">{t.footer.support}</a>
          <a href="/privacy" hrefLang="en">{t.footer.privacy}</a>
          <span>© {new Date().getFullYear()} Graceful Minds</span>
        </div>
      </footer>
    </main>
    </LandingProvider>
  )
}
