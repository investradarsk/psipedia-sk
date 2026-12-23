"use client";

import {useEffect} from "react";
import {useForm,useWatch,type FieldPath} from "react-hook-form";
import {
  CHECKOUT_COUNTRIES, checkoutCountryLabel, checkoutFormValues, checkoutSchema, exampleCheckoutValues,
  type CheckoutCountry, type CheckoutDetails, type CheckoutFormValues,
} from "@/lib/shop-private-checkout";
import styles from "./admin-shop-checkout-form.module.css";

type Props = {
  initial?: CheckoutDetails | null;
  onSubmit: (details: CheckoutDetails) => void;
  onBack: () => void;
  /** Shipping may react to the country only; all customer data remains in form state. */
  onCountryChange?: (country: CheckoutCountry) => void;
};

type TextField = Exclude<keyof CheckoutFormValues, "country" | "billingCountry" | "separateBilling" | "demoAcknowledged">;
type InputOptions = {
  type?: "text" | "email" | "tel";
  inputMode?: "text" | "email" | "tel" | "numeric";
  maxLength?: number;
};

export function AdminShopCheckoutForm({initial,onSubmit,onBack,onCountryChange}:Props) {
  const {register, control, handleSubmit, reset, setError, clearErrors, formState: {errors}} =
    useForm<CheckoutFormValues>({defaultValues:checkoutFormValues(initial),shouldUnregister:false});
  const separateBilling=useWatch({control,name:"separateBilling"});
  const deliveryCountry=useWatch({control,name:"country"});

  useEffect(()=>{
    if (deliveryCountry) onCountryChange?.(deliveryCountry);
  },[deliveryCountry,onCountryChange]);

  function submit(values: CheckoutFormValues) {
    clearErrors();
    const result=checkoutSchema.safeParse(values);
    if(!result.success){
      const seen=new Set<string>();
      for(const issue of result.error.issues){
        const field=String(issue.path[0]??"");
        if(!field||seen.has(field))continue;
        const shouldFocus=seen.size===0;
        seen.add(field);
        setError(field as FieldPath<CheckoutFormValues>,{type:"validation",message:issue.message},{shouldFocus});
      }
      return;
    }
    onSubmit(result.data);
  }

  const attempt=handleSubmit(submit);

  function textField(field:TextField,label:string,options:InputOptions={},wide=false) {
    const id="demo-checkout-"+field;
    const message=errors[field]?.message;
    return <div className={wide?styles.wide:undefined} key={field}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type={options.type??"text"} inputMode={options.inputMode} maxLength={options.maxLength??120}
        autoComplete="off" {...register(field)} aria-required="true" aria-invalid={Boolean(message)}
        aria-describedby={message?id+"-error":undefined}/>
      {message&&<p id={id+"-error"} className={styles.error} role="alert">{message}</p>}
    </div>;
  }
  function countryField(field:"country"|"billingCountry",label:string) {
    const id="demo-checkout-"+field;
    return <div>
      <label htmlFor={id}>{label}</label>
      <select id={id} {...register(field)} aria-required="true" aria-invalid={Boolean(errors[field]?.message)}>
        {CHECKOUT_COUNTRIES.map(value=><option key={value} value={value}>{checkoutCountryLabel(value)}</option>)}
      </select>
    </div>;
  }

  return <section className={styles.checkout} role="form" aria-label="Testovacie údaje objednávky"
    onKeyDown={event=>{
      if(event.key==="Enter"&&event.target instanceof HTMLInputElement&&event.target.type!=="checkbox"){
        event.preventDefault();void attempt();
      }
    }}>
    <h3>Pokladňa bez registrácie</h3>
    <p className={styles.notice}>Použi iba fiktívne údaje. Ide o neverejný test, údaje zostávajú v pamäti prehliadača a nikam sa neodosielajú.</p>
    <button type="button" className={styles.example} onClick={()=>reset(exampleCheckoutValues())}>Vyplniť testovacie údaje</button>
    <fieldset>
      <legend>1. Kontaktné údaje</legend>
      <div className={styles.fields}>
        {textField("contactName","Meno a priezvisko",{maxLength:120},true)}
        {textField("email","E-mail",{type:"email",inputMode:"email",maxLength:254})}
        {textField("phone","Telefón",{type:"tel",inputMode:"tel",maxLength:25})}
      </div>
    </fieldset>
    <fieldset>
      <legend>2. Dodacia adresa</legend>
      <div className={styles.fields}>
        {textField("street","Ulica a číslo domu",{maxLength:120},true)}
        {textField("city","Mesto alebo obec",{maxLength:80})}
        {textField("postalCode","PSČ",{inputMode:"numeric",maxLength:6})}
        {countryField("country","Krajina doručenia")}
      </div>
    </fieldset>
    <fieldset>
      <legend>3. Fakturačné údaje</legend>
      <label className={styles.check}><input type="checkbox" {...register("separateBilling")}/>Fakturačná adresa je iná ako dodacia</label>
      {!separateBilling?<p className={styles.hint}>Použije sa meno a dodacia adresa uvedená vyššie.</p>:<div className={styles.fields}>
        {textField("billingName","Fakturačné meno",{maxLength:120},true)}
        {textField("billingStreet","Fakturačná ulica a číslo",{maxLength:120},true)}
        {textField("billingCity","Fakturačné mesto",{maxLength:80})}
        {textField("billingPostalCode","Fakturačné PSČ",{inputMode:"numeric",maxLength:6})}
        {countryField("billingCountry","Fakturačná krajina")}
      </div>}
    </fieldset>
    <div className={styles.acknowledgment}>
      <label className={styles.check}><input type="checkbox" {...register("demoAcknowledged")}
        aria-invalid={Boolean(errors.demoAcknowledged?.message)} aria-describedby={errors.demoAcknowledged?.message?"demo-checkout-ack-error":undefined}/>Potvrdzujem, že používam iba fiktívne údaje.</label>
      {errors.demoAcknowledged?.message&&<p id="demo-checkout-ack-error" className={styles.error} role="alert">{errors.demoAcknowledged.message}</p>}
    </div>
    <div className={styles.actions}>
      <button type="button" className={styles.secondary} onClick={onBack}>Späť do košíka</button>
      <button type="button" className={styles.primary} onClick={()=>void attempt()}>Skontrolovať testovacie údaje</button>
    </div>
  </section>;
}

export function CheckoutDetailsSummary({details,onEdit}: {details:CheckoutDetails;onEdit:()=>void}) {
  const addressText=(address:CheckoutDetails["delivery"])=>`${address.street}, ${address.postalCode} ${address.city}, ${checkoutCountryLabel(address.country)}`;
  return <section className={styles.review} aria-label="Kontrola kontaktných a dodacích údajov">
    <h4>Testovacie kontaktné a adresné údaje</h4>
    <dl>
      <dt>Kontakt</dt><dd>{details.contact.name}<br/>{details.contact.email}<br/>{details.contact.phone}</dd>
      <dt>Dodacia adresa</dt><dd>{details.delivery.name}<br/>{addressText(details.delivery)}</dd>
      <dt>Fakturačná adresa</dt><dd>{details.separateBilling?<>{details.billing.name}<br/>{addressText(details.billing)}</>:"Rovnaká ako dodacia adresa."}</dd>
    </dl>
    <button type="button" className={styles.secondary} onClick={onEdit}>Upraviť kontaktné a adresné údaje</button>
    <p className={styles.hint}>Údaje sú iba na kontrolu v tejto ukážke. Po simulácii ich nezachovávame.</p>
  </section>;
}
