// Adapted from depictio depictio/viewer/src/about/AboutApp.tsx (MIT, same author)
import "../runs/runs.css";
import "./about.css";
import { type ReactNode, useEffect } from "react";
import { useWho } from "../access";
import { Icon, type IconName } from "../icons";
import embl from "../assets/logos/logo-embl.png";
import { useServer } from "../server";
import { BUILD } from "./build";
import { usePageCrumb } from "../shell/crumb";
import { Logo } from "../shell/Logo";
import { PageHead } from "../shell/PageHead";
import { executorLabel } from "../runs/stateWord";
import { IconChip, SectionCard, type SectionName, Tag } from "../shell/ui";

const TITLE = "About";
const REPO = "https://github.com/spectio-org/spectio";

const DOES: { icon: IconName; section: SectionName; title: string; text: string }[] = [
  { icon: "launch", section: "launch", title: "Launch", text: "Start a Nextflow or Snakemake pipeline from a form built from its own parameters." },
  { icon: "pulse", section: "runs", title: "Watch", text: "Follow every run live: processes, logs, resources, results and reports." },
  { icon: "shield", section: "catalog", title: "Steer with QC gates", text: "Hold a run at a quality gate and decide: go on, or stop." },
  { icon: "server", section: "environments", title: "On your cluster", text: "Runs on SLURM and Kubernetes, with the profiles and resources you set." },
];

const STEPS: { icon: IconName; section: SectionName; title: string; text: ReactNode }[] = [
  { icon: "sector", section: "launch", title: "Mark out a sector", text: <>The augur marks a portion of the sky, the <em>templum</em>.</> },
  { icon: "birds", section: "runs", title: "Watch the signs", text: <>He reads the flight of birds: <em>avis</em>, bird, and <em>specere</em>, to look.</> },
  { icon: "goNoGo", section: "catalog", title: "Go or no-go", text: "The act goes ahead only if the signs are good." },
];

const LINKS: { icon: IconName; section: SectionName; title: string; text: string; href: string }[] = [
  { icon: "file", section: "home", title: "Documentation", text: "Guides, specifications and the changelog.", href: "https://spectio.pages.dev/" },
  { icon: "braces", section: "launch", title: "GitHub", text: "The source code of Spectio.", href: REPO },
  { icon: "alert", section: "runs", title: "Report a bug", text: "Open an issue, with the steps that show it.", href: `${REPO}/issues/new` },
  { icon: "shield", section: "catalog", title: "Licence", text: "The released packages are MIT.", href: `${REPO}#licence` },
];

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className="sp-about-link" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** Where Spectio lives and what it is: the logo, what it does, the name, this server's version and
 * mode (from `GET /version`, already read by the shell), the commit and date the web was built
 * from, links, and depictio, which it works with. */
export function AboutPage() {
  const server = useServer();
  const { central } = useWho();
  usePageCrumb(TITLE);
  useEffect(() => {
    document.title = `${TITLE} · Spectio`;
  }, []);
  return (
    <div className="sp-page sp-about">
      <PageHead section="home" icon="info" title={TITLE} sub="What Spectio is, where it lives and who builds it" />

      <section className="sp-sc sp-about-hero" aria-label="Spectio">
        <Logo height={56} />
        <p className="sp-about-tagline">Launch, watch and steer Nextflow and Snakemake runs.</p>
        <div className="sp-about-tags">
          <Tag tone="brand" icon="tag">
            {server ? `Version ${server.version}` : "Version unknown"}
          </Tag>
          <Tag icon="gitBranch">{`Commit ${BUILD.commit}`}</Tag>
          <Tag icon="person">{central ? "Central mode" : "Single-user mode"}</Tag>
        </div>
      </section>

      <SectionCard title="What Spectio does" icon="layers" description="One place for a pipeline's whole life, on the compute you already have">
        <ul className="sp-about-does">
          {DOES.map(({ icon, section, title, text }) => (
            <li key={title}>
              <IconChip icon={icon} section={section} size="lg" />
              <div>
                <h4>{title}</h4>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard title="The name" icon="eye" description="Spectio, from the Latin: the right to observe the auspices">
        <ol className="sp-about-steps">
          {STEPS.map(({ icon, section, title, text }) => (
            <li key={title}>
              <IconChip icon={icon} section={section} size="xl" />
              <h4>{title}</h4>
              <p>{text}</p>
            </li>
          ))}
        </ol>
        <p className="sp-about-maps">
          <Tag tone="brand" icon="server">
            In Spectio
          </Tag>
          <span>a sector of your cluster, signals from tasks and logs, QC gates.</span>
        </p>
      </SectionCard>

      <SectionCard title="This server" icon="server">
        <dl className="sp-facts sp-facts-rows">
          <div>
            <dt>Version</dt>
            <dd>{server?.version ?? "Unknown"}</dd>
          </div>
          <div>
            <dt>Commit</dt>
            <dd>{BUILD.commit}</dd>
          </div>
          <div>
            <dt>Built</dt>
            <dd>{BUILD.date}</dd>
          </div>
          <div>
            <dt>Mode</dt>
            <dd>{central ? "Central: several users, signed in" : "Single-user: runs as your Unix user"}</dd>
          </div>
          {server && (
            <div>
              <dt>Executor</dt>
              <dd>{executorLabel(server.executor)}</dd>
            </div>
          )}
        </dl>
      </SectionCard>

      <SectionCard title="Resources" icon="externalLink">
        <ul className="sp-about-links">
          {LINKS.map(({ icon, section, title, text, href }) => (
            <li key={title}>
              <ExternalLink href={href}>
                <IconChip icon={icon} section={section} />
                <span className="sp-about-link-text">
                  <strong>{title}</strong>
                  <span>{text}</span>
                </span>
                <Icon name="externalLink" />
              </ExternalLink>
            </li>
          ))}
        </ul>
      </SectionCard>

      <div className="sp-about-pair">
        <SectionCard title="Works with depictio" icon="chart" description="depictio shows the results; Spectio runs the pipelines that produce them.">
          <ExternalLink href="https://github.com/depictio/depictio">
            <span className="sp-about-link-text">
              <strong>depictio</strong>
              <span>github.com/depictio/depictio</span>
            </span>
            <Icon name="externalLink" />
          </ExternalLink>
        </SectionCard>
        <SectionCard title="Built at EMBL" icon="building" description="Developed by Thomas Weber">
          <a className="sp-about-embl" href="https://www.embl.org/" target="_blank" rel="noreferrer">
            <img src={embl} alt="EMBL, the European Molecular Biology Laboratory" />
          </a>
        </SectionCard>
      </div>

      <p className="sp-about-foot">
        {new Date().getFullYear()} Spectio. Developed by Thomas Weber.
      </p>
    </div>
  );
}
