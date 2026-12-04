import { Translate, useI18n } from './i18n';
('use client');

import React, { useContext, useEffect } from 'react';
import { motion, useScroll, useSpring } from 'motion/react';
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Download,
  LockKeyhole,
  KeyRound,
  QrCode,
  SlidersHorizontal,
  ArrowDownRight,
  MessageSquare,
  Moon,
  Sun,
} from 'lucide-react';
import { Brand, Button, IconButton } from './ui';
import { Preferences } from './preferences';
import { SurfaceTilt } from './SurfaceMotion';
import { useSafeMotion, useMotionPreferences } from './motion';
import PrismScene from './PrismScene';
import { EncryptionExperience, InteractiveWorkspace } from './LandingExperience';

export default function Landing({ user, navigate }) {
  const { t } = useI18n();
  const prefs = useContext(Preferences),
    safe = useSafeMotion(10),
    { reduced } = useMotionPreferences(),
    search = location.search,
    start = (user ? '/app' : '/signup') + search;
  const { scrollYProgress } = useScroll();
  const readingProgress = useSpring(scrollYProgress, { stiffness: 220, damping: 35 });
  const go = (path) => (event) => {
    event.preventDefault();
    navigate(path);
  };
  const labParams = new URLSearchParams(search);
  labParams.set('view', 'diagnostics');
  const labPath = (user ? '/app' : '/signup') + '?' + labParams.toString();
  useEffect(() => {
    const id = location.hash.slice(1);
    if (id)
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  }, []);
  return (
    <div className="landing-page studio-landing prism-landing">
      <motion.div
        className="landing-reading-progress"
        style={{ scaleX: reduced ? scrollYProgress : readingProgress }}
        aria-hidden="true"
      />
      <header className="marketing-nav">
        <Brand />
        <span className="brand-edition">
          <Translate text="A LITTLE LESS NOISE." />
        </span>
        <nav className="marketing-links" aria-label={t('Main navigation')}>
          <a href="#features">
            <Translate text="Inside Noise" />
          </a>
          <a href="#security">
            <Translate text="Try encryption" />
          </a>
          <a
            href={(user ? '/app' : '/login') + search}
            onClick={go((user ? '/app' : '/login') + search)}
          >
            {user ? 'Open workspace' : 'Sign in'}
            <ArrowUpRight size={15} />
          </a>
          <IconButton
            icon={prefs.theme === 'dark' ? Sun : Moon}
            label={`Switch to ${prefs.theme === 'dark' ? 'light' : 'dark'} theme`}
            onClick={() => prefs.setTheme(prefs.theme === 'dark' ? 'light' : 'dark')}
          />
        </nav>
      </header>
      <main className="marketing-main" id="main-content" tabIndex={-1}>
        <section className="landing-hero" aria-labelledby="hero-title">
          <motion.div className="hero-copy" {...safe}>
            <p className="eyebrow prism-eyebrow">
              <span className="prism-signal-mark" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <Translate text="MADE FOR REAL CONNECTION" />
            </p>
            <h1 id="hero-title" className="hero-title">
              <Translate text="Your people." />
              <br />
              <Translate text="Your space." />
              <br />
              <span>
                <Translate text="Your signal." />
              </span>
            </h1>
            <p className="hero-description">
              <Translate text="A home for the conversations that move things forward. Private rooms, shared files, and the freedom to make it yours." />
            </p>
            <div className="hero-actions">
              <Button icon={ArrowRight} onClick={() => navigate(start)}>
                {user ? 'Go to your workspace' : 'Create a workspace'}
              </Button>
              <a href="#features" className="text-link">
                <Translate text="Try a conversation" />
                <ArrowDownRight size={17} />
              </a>
            </div>
            <p className="trust-caption">
              <LockKeyhole size={14} />
              <Translate text="Browser encryption in new private rooms." />
            </p>
          </motion.div>
          <motion.figure
            className="hero-preview prism-specimen"
            {...safe}
            transition={{ ...safe.transition, delay: reduced ? 0 : 0.06 }}
            aria-label={t(
              'Two interlocking glass loops, a visual expression of private connection',
            )}
          >
            <div className="prism-specimen-top" aria-hidden="true">
              <span>
                <Translate text="NOISE / PRISM STUDY" />
              </span>
              <span>
                <Translate text="01—01" />
              </span>
            </div>
            <SurfaceTilt className="hero-optical-stage" strength={1.4}>
              <PrismScene />
              <div className="prism-scene-note" aria-hidden="true">
                <KeyRound size={18} />
                <span>
                  <Translate text="Shared space." />
                  <strong>
                    <Translate text="Your room key." />
                  </strong>
                </span>
              </div>
            </SurfaceTilt>
            <figcaption className="prism-specimen-caption">
              <span>
                <span className="prism-caption-line" />
                <Translate text="Connection, by invitation." />
              </span>
              <button
                type="button"
                className="prism-effects-control"
                aria-pressed={prefs.effects === 'reduced'}
                onClick={() => prefs.setEffects(prefs.effects === 'reduced' ? 'full' : 'reduced')}
              >
                <SlidersHorizontal size={14} />
                {prefs.effects === 'reduced' ? 'Enable depth' : 'Reduce effects'}
              </button>
            </figcaption>
          </motion.figure>
        </section>
        <div
          className="capability-strip prism-capabilities"
          aria-label={t('Workspace capabilities')}
        >
          <span>
            <LockKeyhole size={17} />
            <Translate text="Encrypted private rooms" />
          </span>
          <span>
            <QrCode size={17} />
            <Translate text="Scan to connect" />
          </span>
          <span>
            <Bookmark size={17} />
            <Translate text="Keep what matters" />
          </span>
          <span>
            <Download size={17} />
            <Translate text="Take your work with you" />
          </span>
        </div>
        <section className="prism-workspace-tour" id="features" aria-labelledby="features-title">
          <div className="prism-tour-copy">
            <p className="eyebrow">
              <span className="section-index">
                <Translate text="01 /" />
              </span>
              <Translate text="A SPACE THAT WORKS WITH YOU" />
            </p>
            <h2 id="features-title">
              <Translate text="Don’t just look." />
              <br />
              <span>
                <Translate text="Make yourself at home." />
              </span>
            </h2>
            <p>
              <Translate text="Leave a thought. Save it for later. Take a sample file with you. A small, hands-on version of the workspace—right here, before you sign in." />
            </p>
            <a href={start} onClick={go(start)} className="text-link">
              <Translate text="Find your space" />
              <ArrowUpRight size={17} />
            </a>
            <div className="prism-tour-detail">
              <Bookmark size={18} />
              <p>
                <Translate text="Try the bookmark beside a message. Then open Saved to find it again." />
              </p>
            </div>
          </div>
          <div className="prism-desk-frame">
            <InteractiveWorkspace />
            <span className="preview-footnote">
              <Translate text="Interactive local sandbox · No account, network send, or saved history." />
            </span>
          </div>
        </section>
        <section className="prism-feature-section" aria-labelledby="small-details-title">
          <div className="prism-section-heading">
            <p className="eyebrow">
              <span className="section-index">
                <Translate text="02 /" />
              </span>
              <Translate text="SMALL DETAILS. REAL DIFFERENCE." />
            </p>
            <h2 id="small-details-title">
              <Translate text="Less friction." />
              <br />
              <Translate text="More flow." />
            </h2>
          </div>
          <div className="feature-ledger prism-feature-ledger">
            {[
              [
                '01',
                'Get together, effortlessly.',
                'Share a room link or QR code. Scan with your camera, choose a QR image, or paste a link. The same destination, your choice.',
                QrCode,
              ],
              [
                '02',
                'Stay in the conversation.',
                'Reply in context, react, and find an earlier message. Save a useful thought to your own collection and return to it in one step.',
                MessageSquare,
              ],
              [
                '03',
                'Make the space feel right.',
                'Light or dark. Less motion. Clearer contrast and comfortable text. Useful preferences that respect how you like to read and work.',
                SlidersHorizontal,
              ],
              [
                '04',
                'Keep your work portable.',
                'Find shared files in one place. Export your room as Markdown or JSON, and keep the context when you take your work elsewhere.',
                Download,
              ],
            ].map(([number, title, description, Icon]) => (
              <article key={number}>
                <div className="prism-feature-icon">
                  <Icon size={23} />
                </div>
                <span className="ledger-number">{number}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
        <section
          className="studio-trust prism-trust interactive-trust"
          id="security"
          aria-labelledby="trust-title"
        >
          <div className="trust-heading">
            <p className="eyebrow">
              <span className="section-index">
                <Translate text="03 /" />
              </span>
              <Translate text="OPEN ABOUT WHAT’S PRIVATE" />
            </p>
            <h2 id="trust-title">
              <Translate text="A message. A key." />
              <br />
              <span>
                <Translate text="See privacy in action." />
              </span>
            </h2>
            <p>
              <Translate text="Turn your words into ciphertext. Open them with the key. Then change one byte and watch verification refuse the altered packet. Try it here, without sending a word." />
            </p>
          </div>
          <div className="trust-boundary prism-boundary">
            <EncryptionExperience />
            <p>
              <LockKeyhole size={17} />
              <span>
                <Translate text="Room names, membership, and timestamps remain visible to the server. Existing rooms use server-readable history. Share room keys only with people you trust." />
              </span>
            </p>
            <a href={labPath} onClick={go(labPath)} className="text-link">
              <Translate text="Explore the transport lab" />
              <ArrowUpRight size={16} />
            </a>
          </div>
        </section>
        <section className="landing-end prism-end">
          <span className="prism-end-symbol" aria-hidden="true">
            <i />
            <i />
          </span>
          <div>
            <p className="eyebrow">
              <Translate text="THE NEXT GOOD CONVERSATION" />
            </p>
            <h2>
              <Translate text="Starts with your people." />
            </h2>
          </div>
          <Button icon={ArrowRight} onClick={() => navigate(start)}>
            {user ? 'Open your workspace' : 'Start a conversation'}
          </Button>
        </section>
      </main>
      <footer className="landing-footer">
        <Brand />
        <p>
          <Translate text="A little less noise. A lot more connection." />
        </p>
        <nav aria-label={t('Footer navigation')}>
          <a href="#security">Privacy &amp; trust</a>
          <a href={'/login' + search} onClick={go('/login' + search)}>
            <Translate text="Sign in" />
          </a>
          <a
            href="https://github.com/KrithikaReddyC/Noise_Protocol_Chat"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Translate text="Source" />
            <ArrowUpRight size={14} />
          </a>
        </nav>
        <span className="footer-note">
          <Translate text="Noise Chat / Capstone project" />
        </span>
      </footer>
    </div>
  );
}
