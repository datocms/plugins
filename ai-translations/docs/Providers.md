# Providers and settings

This page covers the plugin settings in more detail than the [README](../README.md). Pick a **Provider**, fill in its **API key** and the settings under it, adjust **Exclusions** and **Advanced** if needed, and click **Save**.

## DeepL

- **Key:** use a key from your DeepL account, Pro or Free. Free keys end in `:fx` and need **Key from the DeepL Free plan**. The switch turns on by itself when you paste such a key.
- **Test API key** translates "Hello world" into German and shows the result. If a Free key is tested without the Free endpoint, the message tells you to turn the switch on.
- **Formality** makes translations more or less formal. Target languages that DeepL can't adjust keep its default tone.
- **Tag handling → Preserve formatting** (on by default) asks DeepL to keep the original punctuation and casing instead of correcting them.
- **Tag handling** also has three comma-separated lists of tag names: **Ignored tags** keep their content untranslated (`notranslate,ph` by default), **Non-splitting tags** never split a sentence (`a,code,pre,strong,em,ph,notranslate` by default), and **Splitting tags** always start a new one (empty by default).
- Requests go through DatoCMS's CORS proxy (`cors-proxy.datocms.com`), because DeepL can't be called directly from the browser. You don't need to set anything up.

### Locale regional mappings

DeepL translates into base languages (`en`) and a short list of variants (`en-GB`), and translates from base languages only. **Locale regional mappings** shows what each project locale becomes:

- **A locale without a region**, such as `en` or `pt`, uses DeepL's default (English for the United States, Portuguese for Portugal) until you pick a variant.
- **A region that DeepL doesn't have**, such as `en-AU`, starts on the closest variant, by [Unicode's locale distances](https://www.unicode.org/reports/tr35/tr35.html#LanguageMatching). Save to confirm it, or pick another. Until then, translations use the suggestion and the translation screens show a warning.
- **The other locales** have an exact match, or a language without variants, and nothing to pick.

The list comes from DeepL when the settings open, with a built-in copy in case it can't load. DeepL leaves the text as it is when both locales are the same language, such as `en-US` into `en-GB`.

### Glossaries

Open **Glossaries** to enforce your own terminology. The plugin lists the glossaries your key can use, with their languages and number of entries. They work with every field type, Structured Text included.

- **Default glossary** is used when no language pair below matches the translation.
- **Glossaries by language pair → Add language pair** adds a row with **From**, **To** and **Glossary**. **From** and **To** can be a project locale or **Any locale**.

For each translation, the plugin picks the first match among: the exact language pair, any language into the target, the source into any language, and finally the default glossary. A glossary can hold several language pairs, as the DeepL website makes them: DeepL applies the pair of the translation, and a glossary without that pair is skipped. If DeepL still rejects a glossary, the text is translated again without it. Glossaries only apply to DeepL.

### Style rules

[Style rules](https://developers.deepl.com/docs/customize/using-style-rules) are lists of formatting rules and instructions that you write in your DeepL account, such as where the currency symbol goes. Open **Style rules** to pick a list for each project locale: the menu has the lists of the account of your API key, each with its name, language and style ID. You can use them with glossaries and formality.

A list is for one language, so each locale offers only the lists that fit what it is translated into:

- A list for a base language (`en`) works for all its variants.
- A list for a variant (`en-GB`) needs a locale translated into that variant. For a locale without a region, such as `en`, first pick English (United Kingdom) under **Locale regional mappings**.

If a picked list is deleted in DeepL, or no longer fits its locale, you can't save the settings until you pick another or clear it. Whole-record and bulk translations check the lists before they start, and stop with an error instead of ignoring your rules.

## OpenAI, Google Gemini and Anthropic

| Provider | API key | Model |
| --- | --- | --- |
| **OpenAI** | A secret key from your OpenAI account. | The list has the chat models your key can use. Embedding, audio, moderation, image and realtime models are left out. |
| **Google Gemini** | A key from a Google Cloud project with the Generative Language API enabled. Restrict it to that API and by HTTP referrer if you can. | The list has the text-generation models of that API. |
| **Anthropic** | A key from the Anthropic Console. | The list has the models your key can use. |

The lists load once you enter a valid key. If a list shows "Invalid API Key", check that the key matches the selected provider.

### The translation prompt

Language models follow the **Translation prompt** under **Advanced**. It isn't shown for DeepL or Yandex Translate. The prompt can use these placeholders:

| Placeholder | Replaced with |
| --- | --- |
| `{fieldValue}` | The content to translate. |
| `{fromLocale}` | The source language. |
| `{toLocale}` | The target language. |
| `{recordContext}` | Short text fields of the record in the source locale (under 300 characters, with an API key containing `title`, `name`, `content` or `description`), so the model knows what the record is about. |

The default prompt keeps names and brands unchanged, keeps the original formatting, and preserves [ICU message format](https://unicode-org.github.io/icu/userguide/format_parse/messages/) strings: in `{count, plural, one {# message} other {# messages}}`, only the words inside the brackets are translated. Changing the prompt can break translations, so test it on a single field first. **Restore defaults** brings back the default prompt, field types, feature switches and exclusions, and switches the provider back to OpenAI. Click **Save** to apply it.

## Yandex Translate

- **Key:** create a Yandex Cloud service account with the `ai.translate.user` role, and an API key with the `yc.ai.translate.execute` scope. See the [Yandex Translate setup guide](https://aistudio.yandex.ru/docs/en/translate/quickstart.html).
- **Folder ID** is optional. Leave it empty to let Yandex use the service account's home folder.
- **Test credentials** asks Yandex for its list of supported languages and reports how many it returned.
- Locales are matched to Yandex's languages exactly first (such as `pt-BR` or `sr-Latn`), then by base language (`fr-CA` becomes `fr`). A target locale Yandex doesn't support stops with an error.
- Each request holds at most 10,000 characters. Longer content is split into several requests, but a single piece of text over the limit fails with an error asking you to shorten it, so HTML, Markdown and placeholders are never cut in half.
- Requests go through DatoCMS's CORS proxy, because Yandex can't be called directly from the browser.
- Spell checking, custom models, inline glossaries and IAM-token sign-in aren't supported.

## Exclusions

Open **Exclusions** in the settings to see three lists:

- **Excluded models:** hides the field menu actions, the sidebar panel and the table action for those models.
- **Excluded roles:** hides the same actions for those roles.
- **Excluded fields:** skips those fields everywhere, bulk translations included.

## Troubleshooting

- **The translation actions don't appear:** the field must be localized, its type must be in **Translatable field types** (under **Advanced**), it mustn't be excluded, and the record needs at least two locales.
- **"Set up an AI provider" or "Translation isn't set up":** the selected provider has no key, or no model for OpenAI, Gemini or Anthropic. Open the plugin settings and save valid credentials.
- **Rate limit or quota errors:** translate fewer records at a time, pick a lighter model, or raise your quota with the provider.
- **Model not found:** pick another model from the list. Providers retire models over time.
- **Understanding a failure:** turn on **Debug logging** under **Advanced** and repeat the translation. Each request and response is printed to the browser console, with API keys hidden.
