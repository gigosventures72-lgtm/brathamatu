import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, EmptyState, PageLoader, Table } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import type { PosCustomerStatement } from "../../lib/api/pos";
import { fetchTenantBranding } from "../../lib/api/tenant-settings";
import {
  buildDocumentHtml,
  documentFileName,
  downloadDocumentHtml,
  printDocumentHtml,
  shareDocumentHtml,
  viewDocumentHtml,
  type BrandedDocument,
} from "../../lib/documents/document";
import { formatDate, formatDateTime, formatMoney } from "../../lib/formatting";
import { useCurrentUser } from "../../lib/auth/hooks";
import { usePortalOverview, usePortalStatement } from "../../lib/portal/hooks";
import { FileText } from "lucide-react";
import { PortalLayout } from "./PortalLayout";

export function PortalStatementPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id ?? null;
  const overview = usePortalOverview(tenantId);
  const statementQuery = usePortalStatement(overview.data?.type === "customer" ? tenantId : null);

  const [docError, setDocError] = useState<string | null>(null);
  const statement = statementQuery.data;
  const customer = overview.data?.type === "customer" ? overview.data.customer : null;
  const tenantName = overview.data?.tenant.name ?? "";

  const brandingQuery = useQuery({
    queryKey: ["tenants", tenantId, "settings", "branding"],
    queryFn: () => fetchTenantBranding(tenantId as string),
    enabled: Boolean(tenantId) && statement !== undefined,
    retry: false,
  });

  function buildDoc(): { doc: BrandedDocument; html: string; fileName: string } | null {
    if (!statement || !customer) return null;
    const currency = statement.currency;
    const doc: BrandedDocument = {
      kind: "CUSTOMER STATEMENT",
      reference: `STMT-${customer.id.slice(0, 8).toUpperCase()}`,
      date: statement.generated_at ? formatDateTime(statement.generated_at) : null,
      partyLabel: "Customer",
      partyName: customer.name,
      partyLines: [customer.phone, customer.email, customer.address].filter(
        (line): line is string => Boolean(line),
      ),
      metaRows: [
        {
          label: "Closing balance",
          value: formatMoney(statement.totals.closing_balance, currency),
        },
        { label: "Period", value: "All transactions to date" },
      ],
      lines: [],
      ledger: {
        headers: ["Date", "Description", "Debit", "Credit", "Balance"],
        rows: statement.entries.map((entry) => ({
          date: entry.date ? formatDate(entry.date) : "—",
          description: entry.description,
          debit: entry.debit > 0 ? formatMoney(entry.debit, currency) : "",
          credit: entry.credit > 0 ? formatMoney(entry.credit, currency) : "",
          balance: formatMoney(entry.balance, currency),
        })),
      },
      totals: [
        { label: "Total billed", value: formatMoney(statement.totals.billed, currency) },
        { label: "Total paid", value: formatMoney(statement.totals.paid, currency) },
        {
          label: "Closing balance",
          value: formatMoney(statement.totals.closing_balance, currency),
          strong: true,
        },
      ],
      currency,
      wide: true,
    };
    return {
      doc,
      html: buildDocumentHtml(doc, brandingQuery.data, tenantName),
      fileName: documentFileName(doc),
    };
  }

  function withDoc(action: "preview" | "print" | "download" | "share") {
    setDocError(null);
    const built = buildDoc();
    if (!built) {
      setDocError("Statement is still loading — try again in a moment.");
      return;
    }
    const title = `${built.doc.kind} ${built.doc.reference}`;
    if (action === "preview") {
      const win = viewDocumentHtml(title, built.html);
      if (!win) setDocError("Pop-ups are blocked. Allow pop-ups to preview documents.");
    } else if (action === "print") {
      const win = printDocumentHtml(title, built.html);
      if (!win) setDocError("Pop-ups are blocked. Allow pop-ups to print documents.");
    } else if (action === "download") {
      downloadDocumentHtml(built.fileName, built.html);
    } else {
      void shareDocumentHtml(
        title,
        built.html,
        `${title} — ${customer?.name ?? ""}`,
        built.fileName,
      ).then((result) => {
        if (result === "failed") {
          setDocError("Could not share the statement. Try downloading it instead.");
        }
      });
    }
  }

  return (
    <PortalLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold text-ws-text">Statement</h1>
            <p className="mt-1 text-sm text-ws-muted">
              Your purchases, returns, refunds and payments in date order.
            </p>
          </div>
          {statement && (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => withDoc("preview")}>
                Preview
              </Button>
              <Button variant="secondary" onClick={() => withDoc("print")}>
                Print
              </Button>
              <Button variant="secondary" onClick={() => withDoc("download")}>
                Download
              </Button>
              <Button variant="secondary" onClick={() => withDoc("share")}>
                Share
              </Button>
            </div>
          )}
        </div>

        {overview.isLoading || (statementQuery.isLoading && !statement) ? (
          <PageLoader label="Building statement…" />
        ) : overview.isError ? (
          <Alert kind="error">Could not load your portal.</Alert>
        ) : overview.data?.type !== "customer" ? (
          <EmptyState
            title="Statements are for customers"
            description="Supplier accounts see purchase orders under Orders."
          />
        ) : statementQuery.isError ? (
          <Alert kind="error">
            {statementQuery.error instanceof ApiError
              ? statementQuery.error.message
              : "Could not build the statement."}
          </Alert>
        ) : statement ? (
          <StatementView statement={statement} docError={docError} />
        ) : null}
      </div>
    </PortalLayout>
  );
}

function StatementView({
  statement,
  docError,
}: {
  statement: PosCustomerStatement;
  docError: string | null;
}) {
  return (
    <>
      {docError && <Alert kind="error">{docError}</Alert>}
      <dl className="grid grid-cols-2 gap-3 rounded-xl bg-ws-sunken/60 p-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-ws-faint">Billed</dt>
          <dd className="font-medium">
            {formatMoney(statement.totals.billed, statement.currency)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ws-faint">Paid</dt>
          <dd className="font-medium">{formatMoney(statement.totals.paid, statement.currency)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ws-faint">Returned</dt>
          <dd className="font-medium">
            {formatMoney(statement.totals.returned, statement.currency)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ws-faint">Balance</dt>
          <dd className="font-semibold">
            {formatMoney(statement.totals.closing_balance, statement.currency)}
          </dd>
        </div>
      </dl>
      <Card title="Ledger" icon={<FileText />}>
        {statement.entries.length === 0 ? (
          <EmptyState
            title="No transactions yet"
            description="Your purchases and payments will appear here."
          />
        ) : (
          <Table headers={["Date", "Description", "Debit", "Credit", "Balance"]}>
            {statement.entries.map((entry, index) => (
              <tr key={`${entry.reference ?? "entry"}-${index}`} className="hover:bg-ws-raised/50">
                <td className="px-3 py-2 text-xs text-ws-muted">
                  {entry.date ? formatDate(entry.date) : "—"}
                </td>
                <td className="px-3 py-2 text-xs text-ws-text">{entry.description}</td>
                <td className="px-3 py-2 text-xs">
                  {entry.debit > 0 ? formatMoney(entry.debit, statement.currency) : "—"}
                </td>
                <td className="px-3 py-2 text-xs">
                  {entry.credit > 0 ? formatMoney(entry.credit, statement.currency) : "—"}
                </td>
                <td className="px-3 py-2 text-xs font-medium">
                  {formatMoney(entry.balance, statement.currency)}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
