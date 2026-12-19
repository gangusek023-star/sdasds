import '@fontsource-variable/caveat';
import '@fontsource-variable/inter';
import '@fontsource-variable/montserrat';
import '@fontsource-variable/oswald';
import '@fontsource-variable/playfair-display';
import '@fontsource/bebas-neue';
import '@fontsource/pacifico';

/** Google Fonts shipped with the app, so text works offline and identically everywhere. */
export const FONTS: readonly { family: string; label: string }[] = [
  { family: 'Inter Variable', label: 'Inter' },
  { family: 'Montserrat Variable', label: 'Montserrat' },
  { family: 'Oswald Variable', label: 'Oswald' },
  { family: 'Playfair Display Variable', label: 'Playfair Display' },
  { family: 'Caveat Variable', label: 'Caveat' },
  { family: 'Bebas Neue', label: 'Bebas Neue' },
  { family: 'Pacifico', label: 'Pacifico' },
  { family: 'Georgia', label: 'Georgia (systemowa)' },
  { family: 'Courier New', label: 'Courier New (systemowa)' },
];

/** Canvas text does not trigger font loading the way page text does. */
export async function loadFonts(): Promise<void> {
  // Polish letters live in a separate file of each family.
  const sample = 'Aa ąćęłńóśźż';
  await Promise.allSettled(
    FONTS.flatMap(({ family }) => [400, 700].map((weight) => document.fonts.load(`${weight} 20px "${family}"`, sample))),
  );
}
