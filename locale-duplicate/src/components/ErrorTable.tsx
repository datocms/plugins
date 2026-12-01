import {
  Table,
  type TableColumn,
  useInMemoryTableLayout,
} from 'datocms-react-ui/Table';
import type { DuplicationProgress } from '../services/duplicationTypes';
import { progressUpdateKey } from '../utils/runProgress';

const COLUMNS: TableColumn<DuplicationProgress>[] = [
  {
    name: 'message',
    label: 'Error',
    truncate: false,
    renderCell: (entry) => entry.message,
  },
];

const DEFAULT_LAYOUT = { columns: [{ name: 'message', width: 1 }] };

/** The errors of a duplication, one row each */
export function ErrorTable({ errors }: { errors: DuplicationProgress[] }) {
  const [layout, setLayout] = useInMemoryTableLayout(DEFAULT_LAYOUT);

  return (
    <Table columns={COLUMNS} layout={layout} onLayoutChange={setLayout}>
      <Table.Header />
      <Table.Body>
        {errors.map((entry) => (
          <Table.Row key={progressUpdateKey(entry)} row={entry} />
        ))}
      </Table.Body>
    </Table>
  );
}
