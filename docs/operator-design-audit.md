# Operator dashboard design audit

The main usability problem was finding the next action. A person looking into an access change had to return to the overview, open People and scroll past up to 50 accounts. The new **Activity log** is available from every administration screen. On a phone, open the menu first.

## Findings and changes

| Priority | Observation | Change |
| --- | --- | --- |
| High | The original overview used a 720 px column on a 1280 px display. Primary destinations appeared among account settings, and the navigation disappeared on subpages. | A 236 px sidebar keeps six destinations visible and identifies the current page. Below 768 px the same links open in a sheet. A keyboard skip link goes to the content. |
| High | Grants, revocations and sign-outs repeated down the list, with little separation between accounts. | Each account has one **Manage** button. A side panel identifies the person by email and explains the effect of the selected action before confirmation. |
| High | The activity history sat below an unrelated account search. | The log has its own route, independent of the search query. It displays the target, actor and UTC time. The same recent passkey check protects it. |
| Medium | Opening a workspace and changing its instance metadata appeared to be similar operations. | The overview lists workspaces you can enter. **All workspaces** opens an editor limited to the name and flag. The flag and address help distinguish similar names. |
| Medium | Operators had to visit AI reports to see how close chat was to its limit. | The overview shows current monthly totals and a labelled meter when a limit exists. **Edit limits** jumps directly to the form in the report. |
| Medium | A long email pushed the theme control outside the first sidebar prototype. | The account block now truncates within its column. A Chromium check covers overflow with a long test address. |

The layout follows [Apple’s Layout guide, Visual hierarchy](https://developer.apple.com/design/human-interface-guidelines/layout#Visual-hierarchy), particularly “Order content by relative importance.” The responsive navigation follows [Sidebars, Best practices](https://developer.apple.com/design/human-interface-guidelines/sidebars#Best-practices). The dimensions, breakpoints and Plank signal flags are project choices.

## Verification

The browser checks use isolated test accounts and a production build. The review covered 1280 × 720 desktop and 375 × 800 mobile layouts, both colour schemes, account confirmation and cancellation, keyboard dismissal, passkey access, workspace edits and the activity log. See [operator tests](../tests/e2e/operator.spec.ts).

Calculated contrast ratios from [Plank’s CSS tokens](../src/app/globals.css) are shown below. These measurements apply to the listed solid colour pairs.

| Text and background | Light | Dark |
| --- | ---: | ---: |
| Secondary text on card | 6.61∶1 | 6.49∶1 |
| Blue link on card | 5.77∶1 | 6.50∶1 |
| White text on primary button | 5.31∶1 | 4.51∶1 |

## Remaining limits

- The activity log exposes the latest 50 changes. Finding an older event still requires database access.
- A registered passkey and a recent passkey sign-in are different states. Registration alone does not unlock the directories. The current flow still asks the operator to sign out and back in.
- Browser coverage used Chromium. VoiceOver, Safari and physical touch devices still need hands-on testing.
