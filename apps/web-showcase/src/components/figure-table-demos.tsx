'use client';

import {
  FigureTable,
  FigureTableCell,
  FigureTableHead,
  FigureTableLabel,
  FigureTableRow,
  FigureTableRowSkeleton,
} from '@oppenheimer/design-system-web/figure-table';
import { Panel } from '@oppenheimer/design-system-web/panel';
import { RunsListFoot } from '@oppenheimer/design-system-web/runs-list';

const ROWS = [
  ['Hidden Track: discovery and work plan', '53h 41m', '8m', '161h 24m', '2m', '5'],
  ['New badge in the explorer', '22h 07m', '37m', '29h 34m', '17m', '1'],
  ['XRPL EVM: config, the longest name a person would give a session', '21h 04m', '46m', '125h 49m', '14m', '4'],
  ['Remove the branches that are stale', '33m', '5m', '1h 34m', '0m', '0'],
] as const;

export function FigureTableDemo() {
  return (
    <div className="flex w-full flex-col gap-6">
      <Panel title="Sessions">
        <FigureTable>
          <FigureTableHead>
            <FigureTableLabel>Session</FigureTableLabel>
            <FigureTableCell>Waited</FigureTableCell>
            <FigureTableCell>Working</FigureTableCell>
            <FigureTableCell from="xl">Open</FigureTableCell>
            <FigureTableCell from="2xl">Yours</FigureTableCell>
            <FigureTableCell from="3xl">Restarts</FigureTableCell>
          </FigureTableHead>
          {ROWS.map(([name, waited, working, open, yours, restarts]) => (
            <FigureTableRow key={name}>
              <FigureTableLabel>{name}</FigureTableLabel>
              <FigureTableCell>{waited}</FigureTableCell>
              <FigureTableCell>{working}</FigureTableCell>
              <FigureTableCell from="xl">{open}</FigureTableCell>
              <FigureTableCell from="2xl">{yours}</FigureTableCell>
              <FigureTableCell from="3xl">{restarts}</FigureTableCell>
            </FigureTableRow>
          ))}
          <RunsListFoot range="1–4 of 23" onNext={() => undefined} />
        </FigureTable>
      </Panel>
      <Panel title="Loading">
        <FigureTable aria-busy>
          {[0, 1, 2].map((index) => (
            <FigureTableRowSkeleton key={index} index={index} figures={[undefined, undefined, 'xl', '2xl', '3xl']} />
          ))}
        </FigureTable>
      </Panel>
    </div>
  );
}
