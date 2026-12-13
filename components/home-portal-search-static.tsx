import { SearchIcon } from "@/components/icons";
import { PublicTextInput } from "@/components/public-visual-system/public-form-controls";

/** Section-scoped GET search has no suggestions and needs no client module. */
export function HomePortalSearchStatic({
  action,
  id,
  label,
  panelLabel,
  eyebrow,
  title,
  placeholder,
  buttonLabel,
  defaultValue,
  hidden,
  searchScope,
}: {
  action: string;
  id: string;
  label: string;
  panelLabel: string;
  eyebrow: string;
  title: string;
  placeholder: string;
  buttonLabel: string;
  defaultValue: string;
  hidden: Array<{ name: string; value: string }>;
  searchScope: string;
}) {
  return (
    <section className="home-search-panel" aria-label={panelLabel}>
      <div className="home-search-copy">
        <span>{eyebrow}</span>
        <strong>{title}</strong>
      </div>
      <div className="home-search-main">
        <form action={action} method="get" className="home-search-form" role="search" data-public-search-form={searchScope} data-public-search-ui="main">
          {hidden.map((field) => <input type="hidden" name={field.name} value={field.value} key={field.name} />)}
          <span className="public-search-entry">
            <span className="public-search-icon" aria-hidden="true"><SearchIcon size={21} /></span>
            <label className="sr-only" htmlFor={id}>{label}</label>
            <PublicTextInput appearance="context" id={id} name="q" placeholder={placeholder} defaultValue={defaultValue} autoComplete="off" maxLength={120} />
          </span>
          <button type="submit">{buttonLabel}</button>
        </form>
      </div>
    </section>
  );
}
