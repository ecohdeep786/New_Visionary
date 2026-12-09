# Organization notifications

Apply migration 46 after the [Organization Analytics migration](../organization-analytics/README.md). Apply [the scoped grants](grants.sql) with the schema owner and approved workspace runtime role. Enable `DATA_ORGANIZATION_NOTIFICATIONS_ENABLED=true` alongside `DATA_ORGANIZATION_ENABLED=true` after the data job and runtime grant checks pass.

The inbox reads successful organization activity from a PostgreSQL view over committed audit events. The current institution approval bounds the visible history. Owners and administrators see approved membership and academic activity. Billing updates require the owner role. Cohort, curriculum, analytics and billing entries follow the corresponding feature flag. Each membership and institution approval has independent read receipts and saved inbox position.

Opening an update commits its read receipt and selected position together. A bulk command marks visible events through the latest item the user reviewed. Events committed later remain unread. The header count and inbox refresh from the same server scope. Run the browser check against the existing staging jobs before enabling the feature for real users.
