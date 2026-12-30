/**
 * The leading icon of a one-line trigger, set inline before its label so its
 * middle sits on the middle of the label's capitals, 0.36em above the
 * baseline (SF Pro's capitals are 0.705em, Inter's 0.727em): a 15px box
 * raised by that height less half its own. Centring the icon's box on the
 * label's box instead puts it wherever the font sets its capitals in the
 * line, two pixels low under Inter. The raise counts from the box's bottom,
 * so an empty `::before` the box's full height comes first: a flex box takes
 * its baseline from its first child, and a 6px status dot would otherwise
 * leave it 4.5px up and the dot that much low. The caller adds its row's gap
 * after it.
 */
export const ICON_ON_CAPS =
  'inline-flex h-[15px] items-center before:h-full align-[calc(0.36em-7.5px)] [&_svg:not([class*=size-])]:size-3.5';
