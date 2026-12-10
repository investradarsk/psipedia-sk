import { encodeNotion, notionToAdmin, equivalentProfileValue } from "./notion-profile-v4-values.mjs";

export const propertyId=id=>decodeURIComponent(id);
export function profileProperty(page,m){
 const matches=Object.values(page.properties??{}).filter(p=>p.id&&propertyId(p.id)===propertyId(m.notionPropertyId));
 if(matches.length!==1)throw Error("V4_PROPERTY_MISSING:"+m.adminFieldId);
 return matches[0];
}

function isUnrepresentableBreedGallery(m, error) {
  return m.adminFieldId === "breeds.gallery" && error instanceof Error &&
    (error instanceof SyntaxError || [
      "EXPECTED_ARRAY", "INVALID_IMAGE_URL", "V4_INVALID_BREED_GALLERY_URL", "V4_BREED_GALLERY_LIMIT",
    ].includes(error.message));
}

export function encodeAdminProfileProperty(m, value, ctx) {
  try {
    return encodeNotion(m, value, ctx);
  } catch (error) {
    // No implicit data repair: do not touch an unrepresentable historical
    // Admin gallery, but let the rest of the profile continue syncing.
    if (!isUnrepresentableBreedGallery(m, error)) throw error;
    return undefined;
  }
}

// The caller has already encoded or decoded the incoming value. A format
// error here can therefore only belong to the stored destination time.
function matchesBeforeWrite(mapping, adminValue, property, ctx) {
  try {
    return equivalentProfileValue(mapping, adminValue, property, ctx);
  } catch (error) {
    if (mapping.field.adminType === "time" && error instanceof Error &&
        error.message === "INVALID_TIME:" + mapping.adminFieldId) return false;
    throw error;
  }
}

/** Compare current complete mapped profile. If different, send it all. */
export async function pushProfile({fields,adminValues,page,port,ctx={}}){
 const properties={}, writtenFields=[];let different=false;
 for(const m of fields){
  const value=adminValues[m.adminFieldId];
  const encoded = encodeAdminProfileProperty(m, value, ctx);
  if (!encoded) continue;
  const p=await port.readProperty(page,m);
  properties[m.notionPropertyId]=encoded;
  writtenFields.push(m);
  try {
   if(!matchesBeforeWrite(m,value,p,ctx))different=true;
  } catch (error) {
   // The old Notion field was never synchronized. An authorized Admin
   // push may replace its old invalid text with canonical valid URLs.
   // An exact Admin timestamp can replace a date-only Notion value.
   // Never interpret that day as midnight or replace it with an empty value.
   const recoverLastSeen = m.adminFieldId === "lost-found.lastSeenDateTime"
     && error instanceof Error && error.message === "INVALID_DATETIME"
     && typeof p?.date?.start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.date.start)
     && typeof encoded.date?.start === "string";
   if (!isUnrepresentableBreedGallery(m, error) && !recoverLastSeen) throw error;
   different = true;
  }
 }
 if(!different)return {written:0};
 await port.patchPage(page,properties);
 for(const m of writtenFields){
  const p=await port.readProperty(page,m);
  if(!equivalentProfileValue(m,adminValues[m.adminFieldId],p,ctx))throw Error("V4_REMOTE_VALUE_NOT_CONFIRMED:"+m.adminFieldId);
 }
 return {written:writtenFields.length};
}

/** Classify the original error without logging messages, values or stacks. */
const breedValidationCodes=new Set([
 "BREED_DRAFT_REQUIRED_RATINGS","BREED_DRAFT_RATING_INVALID","BREED_DRAFT_REQUIRED_FCI_GROUP",
 "BREED_CONTROLLED_SELECT_INVALID","BREED_CONTROLLED_MULTI_SELECT_INVALID",
 "BREED_CONTROLLED_INPUT_INVALID","BREED_CONTROLLED_ALIAS_CONFLICT","BREED_CONTROLLED_EDIT_CONFLICT",
 "BREED_CONTROLLED_BREED_MISSING","BREED_COMBINED_FIELD_UNKNOWN","BREED_COMBINED_FIELD_UNMAPPED",
 "BREED_COMBINED_COLUMN_UNMAPPED","BREED_COMBINED_RELOAD_FAILED",
]);

export function v4InboundDiagnosticCause(error){
 const message=error instanceof Error?error.message:"";
 const status=/^Notion API ([45]\d{2}):/.exec(message)?.[1];
 if(status)return "NOTION_HTTP_"+status;
 const code=message.split(":",1)[0];
 if(breedValidationCodes.has(code))return code;
 if(/^(?:V4_|NOTION_|INVALID_|UNKNOWN_|MISSING_|REQUIRED_|DIRECTORY_|SERVICE_|ARCHIVED_|DUPLICATE_|INCOMPLETE_|UNSUPPORTED_|UNRESOLVED_|PROTECTED_|SCALAR_)[A-Z0-9_]{1,85}$/.test(code))return code;
 if(/^D1_(?:ERROR|EXEC_ERROR):/.test(message)){
  if(/no such (?:table|column)|has no column named/i.test(message))return "D1_SCHEMA_MISMATCH";
  if(/too many SQL variables|too many bound parameters/i.test(message))return "D1_SQL_PARAMETER_LIMIT";
  if(/not null constraint failed/i.test(message))return "D1_NOT_NULL_CONSTRAINT";
  if(/foreign key constraint failed/i.test(message))return "D1_FOREIGN_KEY_CONSTRAINT";
  if(/unique constraint failed/i.test(message))return "D1_UNIQUE_CONSTRAINT";
  if(/check constraint failed/i.test(message))return "D1_CHECK_CONSTRAINT";
  return /\bSQLITE_(?:CONSTRAINT(?:_[A-Z]+)?|BUSY|LOCKED|ERROR|READONLY|CORRUPT|TOOBIG|MISMATCH|RANGE|FULL)\b/.exec(message)?.[0]??"D1_ERROR";
 }
 if(error instanceof TypeError){
  if(/Cannot (?:read|set) properties of (?:null|undefined)/.test(message))return "TYPE_ERROR_NULLISH_PROPERTY";
  if(/ is not a function/.test(message))return "TYPE_ERROR_NOT_CALLABLE";
  return "TYPE_ERROR";
 }
 if(error instanceof RangeError)return "RANGE_ERROR";
 if(error instanceof ReferenceError)return "REFERENCE_ERROR";
 return "UNCLASSIFIED_ERROR";
}

// Only fixed method aliases and source positions; never emit the exception text/stack.
const V4_CALL_TARGETS=new Set([
 "trim","map","filter","some","includes","prepare","bind","first","all","batch",
 "getManagedDirectoryProfileById","updateManagedDirectoryProfile",
 "assertProfilePublicationIdentity","normalizeManagedDirectoryProfileInput",
 "planDirectory0173EditorialSqlMirror","planDirectoryStep3PresentationSqlMirror",
 "planDirectoryExtraSqlTextMirror","planDirectorySecondaryCategorySqlMirror",
 "reconcileGeoAfterSourceMutation","hasOwn",
]);
export function v4InboundCallDetails(error){
 if(!(error instanceof TypeError)||!error.message.includes(" is not a function"))return {};
 const target=/\b([A-Za-z_$][\w$]*) is not a function\b/.exec(error.message)?.[1];
 const frame=(error.stack??"").split("\n").slice(1,6).map(line=>
  /(?:^|[\/(\s])((?:index|worker|handler|directory-store|notion-profile-v4-admin-write)\.(?:mjs|js|ts)):(\d{1,8}):(\d{1,8})\)?$/.exec(line)?.slice(1,4).join(":")
 ).find(Boolean);
 return {...(target&&V4_CALL_TARGETS.has(target)?{call:target}:{}),...(frame?{location:frame}:{})};
}

/** Decode every supplied field before calling the canonical Admin writer.
 * Always read current Notion values, never values from the webhook receipt. */
export async function pullProfile({fields,page,port,ctx={},adminValues,mark=(_phase,_field)=>{},shouldDefer=async()=>false,includeDecodedField=(_mapping,_value)=>true,readAdminAfterWrite}){
 const expected = [];
 for(const m of fields){
  mark("read_property",m.adminFieldId);
  const p=await port.readProperty(page,m);
  mark("decode_property",m.adminFieldId);
  const value=notionToAdmin(m,p,ctx);
  if(!includeDecodedField(m,value))continue;
  expected.push({ mapping: m, property: p, value });
 }
 // The Admin model stores the exact birth date or an estimate. Older
 // Notion pages can contain both, so compare and verify the effective value.
 const hasBirthDate = expected.some(({ mapping, value }) =>
  mapping.adminFieldId === "adoptions.birthDate" && value !== null);
 if (hasBirthDate) {
  const age = expected.find(({ mapping }) => mapping.adminFieldId === "adoptions.approximateAgeMonths");
  if (age) {
   age.value = null;
   age.property = { ...age.property, number: null };
  }
 }
 let different = false;
 for (const { mapping: m, property: p } of expected) {
  mark("compare_property",m.adminFieldId);
  if(!matchesBeforeWrite(m,adminValues[m.adminFieldId],p,ctx))different=true;
 }
 if(await shouldDefer())return {deferred:true};
 if(!different)return {written:0};
 mark("admin_write",undefined);
 const updates = expected.map(({ mapping, value }) => ({ mapping, value }));
 await port.writeFields(updates);
 // Confirm persisted values, not just the writer's successful return.
 // The source is the same fully decoded Notion snapshot, never a new fetch.
 if(readAdminAfterWrite){
  mark("read_admin_after_write",undefined);
  const saved=await readAdminAfterWrite(updates.map(x=>x.mapping));
  for(const {mapping:m,property:p} of expected){
   mark("verify_admin_property",m.adminFieldId);
   if(!equivalentProfileValue(m,saved[m.adminFieldId],p,ctx))
    throw Error("V4_ADMIN_VALUE_NOT_CONFIRMED:"+m.adminFieldId);
  }
 }
 return {written:updates.length};
}
